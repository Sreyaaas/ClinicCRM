import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, handleApiError, parseJsonBody } from '@/lib/api';
import { assertRateLimit } from '@/lib/rate-limit';
import { isDemoUser } from '@/lib/demo-restriction';
import { prisma } from '@/lib/prisma';
import { createPasswordResetToken } from '@/lib/password-reset';
import { sendPasswordResetEmail } from '@/lib/email';

const forgotPasswordSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
});

function getTrustedOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prodHost) {
    return `https://${prodHost.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  }
  const vercelHost = process.env.VERCEL_URL?.trim();
  if (vercelHost) {
    return `https://${vercelHost.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  }
  return new URL(request.url).origin;
}

export async function POST(request: Request) {
  try {
    assertRateLimit(request, {
      action: 'forgot_password_ip',
      limit: 5,
      windowMs: 15 * 60 * 1000,
      message: 'Too many password reset requests. Please wait a few minutes.',
    });

    const body = await parseJsonBody(request, forgotPasswordSchema);

    const user = await prisma.user.findUnique({
      where: { email: body.email },
      select: { id: true, name: true, email: true, passwordHash: true, isActive: true },
    });

    // Return generic success for missing, inactive, or demo accounts to prevent email enumeration
    if (!user || !user.isActive || isDemoUser(user)) {
      return NextResponse.json({
        ok: true,
        message: 'If an account exists with this email, a reset link has been sent.',
      });
    }

    const token = await createPasswordResetToken(user);

    // Always build reset URL from a trusted server origin (prevents Host header poisoning)
    const origin = getTrustedOrigin(request);
    const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(token)}`;

    const emailResult = await sendPasswordResetEmail({
      to: user.email,
      userName: user.name,
      resetUrl,
    });

    if (!emailResult.ok) {
      throw new ApiError(500, 'Unable to send reset email right now. Please try again later.', 'EMAIL_SEND_FAILED');
    }

    return NextResponse.json({
      ok: true,
      message: 'If an account exists with this email, a reset link has been sent.',
    });
  } catch (error) {
    return handleApiError(error);
  }
}
