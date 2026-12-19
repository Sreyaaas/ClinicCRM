import test from 'node:test';
import assert from 'node:assert';
import { getIstDayBounds, isValidDayString } from '../src/lib/date';
import { checkRateLimit } from '../src/lib/rate-limit';
import { getInvoiceLockKey } from '../src/lib/slot-lock';

test('isValidDayString: accepts real YYYY-MM-DD dates and rejects invalid calendar dates', () => {
  assert.strictEqual(isValidDayString('2026-12-19'), true);
  assert.strictEqual(isValidDayString('2024-02-29'), true); // leap year
  assert.strictEqual(isValidDayString('2026-02-29'), false); // non-leap year
  assert.strictEqual(isValidDayString('2026-02-31'), false);
  assert.strictEqual(isValidDayString('2026-13-01'), false);
  assert.strictEqual(isValidDayString('not-a-date'), false);
  assert.strictEqual(isValidDayString('2026-1-1'), false);
});

test('getIstDayBounds: falls back safely on malformed input without throwing Invalid Date', () => {
  const bounds = getIstDayBounds('invalid-day');
  assert.ok(!Number.isNaN(bounds.start.getTime()));
  assert.ok(!Number.isNaN(bounds.end.getTime()));
  assert.ok(bounds.end.getTime() > bounds.start.getTime());
});

test('getInvoiceLockKey: deterministic, clinic-scoped, and signed 32-bit int safe', () => {
  const k1 = getInvoiceLockKey('clinic-aaa');
  const k2 = getInvoiceLockKey('clinic-aaa');
  const k3 = getInvoiceLockKey('clinic-bbb');

  assert.strictEqual(k1, k2);
  assert.notStrictEqual(k1, k3);
  assert.ok(Number.isInteger(k1));
  assert.ok(k1 >= -2147483648 && k1 <= 2147483647);
});

test('checkRateLimit: enforces per-key window limits cleanly', () => {
  const key = `test-window-${Date.now()}`;
  const first = checkRateLimit(key, 2, 60_000);
  const second = checkRateLimit(key, 2, 60_000);
  const third = checkRateLimit(key, 2, 60_000);

  assert.strictEqual(first.allowed, true);
  assert.strictEqual(second.allowed, true);
  assert.strictEqual(third.allowed, false);
  assert.ok(third.retryAfterSeconds >= 1);
});
