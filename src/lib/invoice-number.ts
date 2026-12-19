import type { Prisma, PrismaClient } from '@prisma/client';
import { getIstDayString } from './date';

type TxClient = Prisma.TransactionClient | PrismaClient;

export async function generateNextInvoiceNumber(tx: TxClient, clinicId: string): Promise<string> {
  const year = getIstDayString().slice(0, 4);
  const prefix = `INV-${year}-`;
  const latest = await tx.billingRecord.findFirst({
    where: {
      clinicId,
      invoiceNumber: { startsWith: prefix },
    },
    orderBy: { invoiceNumber: 'desc' },
    select: { invoiceNumber: true },
  });

  let nextNum = 1;
  if (latest?.invoiceNumber) {
    const match = latest.invoiceNumber.match(/(\d+)$/);
    if (match) {
      nextNum = Number.parseInt(match[1], 10) + 1;
    }
  } else {
    const count = await tx.billingRecord.count({
      where: {
        clinicId,
        invoiceNumber: { startsWith: prefix },
      },
    });
    nextNum = count + 1;
  }

  let candidate = `${prefix}${String(nextNum).padStart(4, '0')}`;
  while (
    (await tx.billingRecord.count({
      where: { clinicId, invoiceNumber: candidate },
    })) > 0
  ) {
    nextNum++;
    candidate = `${prefix}${String(nextNum).padStart(4, '0')}`;
  }

  return candidate;
}
