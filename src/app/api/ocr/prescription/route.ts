import { NextResponse } from 'next/server';
import { ApiError, handleApiError, requireApiUser } from '@/lib/api';
import { assertDemoAiQuota, isDemoUser } from '@/lib/demo-restriction';
import { extractPrescriptionWithGemini } from '@/lib/gemini-ocr';
import { prisma } from '@/lib/prisma';
import { assertRateLimit } from '@/lib/rate-limit';

const ALLOWED_OCR_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);
const MAX_OCR_BYTES = 8 * 1024 * 1024; // 8 MB raw image ceiling

export async function POST(request: Request) {
  try {
    // Ensure caller is an authenticated doctor or staff with an active subscription/trial
    const user = await requireApiUser({ requireActiveSub: true });

    assertRateLimit(request, {
      action: 'ocr_scan_clinic',
      limit: 30,
      windowMs: 10 * 60 * 1000,
      customKey: user.clinicId,
      message: 'Too many prescription scans in a short time. Please wait a few minutes.',
    });

    // Check demo walkthrough restriction: max 1 AI scan credit
    await assertDemoAiQuota(user);

    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      throw new ApiError(
        503,
        'Prescription scanning is temporarily unavailable. Please contact support.',
        'GEMINI_KEY_MISSING'
      );
    }

    const contentType = request.headers.get('content-type') || '';
    let base64Data = '';
    let mimeType = 'image/jpeg';

    if (contentType.includes('application/json')) {
      let json: { imageBase64?: unknown; mimeType?: unknown };
      try {
        json = (await request.json()) as { imageBase64?: unknown; mimeType?: unknown };
      } catch {
        throw new ApiError(400, 'Invalid JSON request body.', 'INVALID_JSON');
      }
      if (!json.imageBase64 || typeof json.imageBase64 !== 'string') {
        throw new ApiError(400, 'Missing imageBase64 in request body.', 'INVALID_PAYLOAD');
      }
      base64Data = json.imageBase64.includes(',') ? json.imageBase64.split(',')[1] : json.imageBase64;
      if (typeof json.mimeType === 'string' && json.mimeType.trim()) {
        mimeType = json.mimeType.trim().toLowerCase();
      }
    } else if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = formData.get('file');
      if (!file || !(file instanceof File)) {
        throw new ApiError(400, 'Missing prescription image file.', 'INVALID_FILE');
      }
      if (file.size === 0 || file.size > MAX_OCR_BYTES) {
        throw new ApiError(400, 'Prescription image must be under 8 MB.', 'FILE_TOO_LARGE');
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      base64Data = buffer.toString('base64');
      mimeType = (file.type || 'image/jpeg').toLowerCase();
    } else {
      throw new ApiError(400, 'Unsupported Content-Type. Send JSON or multipart/form-data.', 'UNSUPPORTED_MEDIA');
    }

    if (!ALLOWED_OCR_MIMES.has(mimeType)) {
      throw new ApiError(400, 'Unsupported image type. Upload JPG, PNG, WebP, or HEIC.', 'UNSUPPORTED_MIME');
    }
    const approxBytes = Math.floor((base64Data.length * 3) / 4);
    if (approxBytes === 0 || approxBytes > MAX_OCR_BYTES) {
      throw new ApiError(400, 'Prescription image must be under 8 MB.', 'FILE_TOO_LARGE');
    }

    const result = await extractPrescriptionWithGemini({
      imageBase64: base64Data,
      mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
      apiKey,
    });

    if (isDemoUser(user)) {
      await prisma.auditLog.create({
        data: {
          clinicId: user.clinicId,
          actorUserId: user.id,
          actorName: user.name,
          action: 'AI_OCR_SCAN',
          entityType: 'GeminiOCR',
          summary: `Demo AI Scan credit used by ${user.name}`,
        },
      });
    }

    return NextResponse.json({
      ok: true,
      data: result,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
