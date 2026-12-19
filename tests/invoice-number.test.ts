import test from 'node:test';
import assert from 'node:assert';
import { getIstDayString } from '../src/lib/date';
import { generateNextInvoiceNumber } from '../src/lib/invoice-number';

test('Invoice number generates standard INV-YYYY-XXXX format', async () => {
  const currentYear = getIstDayString().slice(0, 4);
  const mockTx = {
    billingRecord: {
      findFirst: async () => null,
      count: async () => 0,
    },
  };

  const invoice = await generateNextInvoiceNumber(mockTx as unknown as Parameters<typeof generateNextInvoiceNumber>[0], 'clinic-1');
  assert.strictEqual(invoice, `INV-${currentYear}-0001`);
});

test('Invoice number handles collisions safely', async () => {
  const currentYear = getIstDayString().slice(0, 4);
  const mockTx = {
    billingRecord: {
      findFirst: async () => ({ invoiceNumber: `INV-${currentYear}-0004` }),
      count: async ({ where }: { where: { clinicId?: string; invoiceNumber?: string } }) => {
        if (where.invoiceNumber === `INV-${currentYear}-0005`) return 1; // exists
        if (where.invoiceNumber === `INV-${currentYear}-0006`) return 0; // free
        return 4;
      },
    },
  };

  const invoice = await generateNextInvoiceNumber(mockTx as unknown as Parameters<typeof generateNextInvoiceNumber>[0], 'clinic-1');
  assert.strictEqual(invoice, `INV-${currentYear}-0006`);
});
