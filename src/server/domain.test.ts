import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  applyBulkKeyImport,
  computeAdminMetrics,
  createInitialDatabase,
  createSignedToken,
  fulfillOrderWithUniqueKey,
  hashPassword,
  toPublicOrderView,
  verifyPassword,
  verifyPaystackSignature,
  verifySignedToken,
} from './domain';
import { formatNaira, parseBulkKeys, validateCheckoutInput } from '../shared/validation';

test('Paystack webhook HMAC-SHA512 verification accepts valid signature and rejects tampering', () => {
  const secret = 'sk_test_mock_secret_12345';
  const payload = JSON.stringify({ event: 'charge.success', data: { reference: 'AKF-123', amount: 500000 } });
  const validSig = crypto.createHmac('sha512', secret).update(payload).digest('hex');

  assert.equal(verifyPaystackSignature(payload, validSig, secret), true);
  assert.equal(verifyPaystackSignature(payload, undefined, secret), false);
  assert.equal(verifyPaystackSignature(payload, validSig, undefined), false);
  assert.equal(verifyPaystackSignature(payload + ' ', validSig, secret), false);
  assert.equal(verifyPaystackSignature(payload, 'deadbeef', secret), false);
});

test('fulfillOrderWithUniqueKey assigns exactly one unique key and stays idempotent on duplicate webhooks', () => {
  const db = createInitialDatabase();
  const pendingOrder = db.orders.find((o) => o.status === 'pending');
  assert.ok(pendingOrder, 'Seed pending order should exist');

  const first = fulfillOrderWithUniqueKey(db, {
    reference: pendingOrder.reference,
    paidAmountKobo: pendingOrder.amountKobo,
    paidCurrency: 'NGN',
    deliveryMethod: 'paystack_webhook',
    nowIso: '2026-12-18T14:00:00.000Z',
  });

  assert.equal(first.outcome, 'fulfilled');
  assert.ok(first.assignedKey?.code);
  assert.equal(first.assignedKey?.status, 'sold');
  assert.equal(pendingOrder.status, 'paid');
  assert.equal(pendingOrder.assignedKeyCode, first.assignedKey?.code);

  // Replaying webhook must NOT assign a second key
  const second = fulfillOrderWithUniqueKey(db, {
    reference: pendingOrder.reference,
    paidAmountKobo: pendingOrder.amountKobo,
    paidCurrency: 'NGN',
    deliveryMethod: 'paystack_webhook',
  });

  assert.equal(second.outcome, 'already_fulfilled');
  assert.equal(second.assignedKey?.code, first.assignedKey?.code);

  const assignedToOrder = db.licenseKeys.filter((k) => k.assignedReference === pendingOrder.reference);
  assert.equal(assignedToOrder.length, 1);
});

test('fulfillOrderWithUniqueKey blocks delivery on underpayment or currency mismatch', () => {
  const db = createInitialDatabase();
  const pendingOrder = db.orders.find((o) => o.status === 'pending');
  assert.ok(pendingOrder);

  const underpaid = fulfillOrderWithUniqueKey(db, {
    reference: pendingOrder.reference,
    paidAmountKobo: pendingOrder.amountKobo - 100,
    paidCurrency: 'NGN',
    deliveryMethod: 'paystack_webhook',
  });

  assert.equal(underpaid.outcome, 'amount_mismatch');
  assert.equal(pendingOrder.status, 'amount_mismatch');
  assert.equal(pendingOrder.assignedKeyCode, null);

  const publicView = toPublicOrderView(pendingOrder);
  assert.equal(publicView.assignedKeyCode, null);
});

test('fulfillOrderWithUniqueKey sets awaiting_stock when no keys remain for plan', () => {
  const db = createInitialDatabase();
  db.licenseKeys = db.licenseKeys.filter((k) => !(k.planId === 'weekly' && k.status === 'available'));
  const pendingOrder = db.orders.find((o) => o.status === 'pending' && o.planId === 'weekly');
  assert.ok(pendingOrder);

  const result = fulfillOrderWithUniqueKey(db, {
    reference: pendingOrder.reference,
    paidAmountKobo: pendingOrder.amountKobo,
    paidCurrency: 'NGN',
    deliveryMethod: 'paystack_webhook',
  });

  assert.equal(result.outcome, 'awaiting_stock');
  assert.equal(pendingOrder.status, 'awaiting_stock');
  assert.equal(pendingOrder.assignedKeyCode, null);
});

test('applyBulkKeyImport deduplicates both input lines and existing sold/available inventory', () => {
  const db = createInitialDatabase();
  const existingCode = db.licenseKeys[0].code;
  const soldCode = db.licenseKeys.find((k) => k.status === 'sold')?.code ?? '';

  const res = applyBulkKeyImport(
    db,
    'daily',
    `${existingCode}\n${soldCode}\nAKF-NEW-1111\nAKF-NEW-1111\nAKF-NEW-2222, AKF-NEW-3333`
  );

  assert.equal(res.added.length, 3);
  assert.equal(res.skippedDuplicates, 2);
  assert.deepEqual(
    parseBulkKeys('AAA-111\nAAA-111\nbbb-222, ccc-333'),
    ['AAA-111', 'bbb-222', 'ccc-333']
  );
});

test('checkout validation rejects invalid email, short name, and bad WhatsApp numbers', () => {
  const bad = validateCheckoutInput({
    planId: 'daily',
    customerName: 'A',
    customerEmail: 'not-an-email',
    whatsappNumber: '12345',
    paymentMethod: 'bank_transfer',
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.customerName);
  assert.ok(bad.errors.customerEmail);
  assert.ok(bad.errors.whatsappNumber);

  const good = validateCheckoutInput({
    planId: 'monthly',
    customerName: 'Emeka Obi',
    customerEmail: 'EMEKA@EXAMPLE.COM',
    whatsappNumber: '+234 803 123 4567',
    paymentMethod: 'bank_transfer',
  });
  assert.equal(good.valid, true);
  assert.equal(good.sanitized?.customerEmail, 'emeka@example.com');
  assert.equal(good.sanitized?.whatsappNumber, '+2348031234567');
});

test('admin password hashing and signed Bearer token validation enforce security', () => {
  const { hash, salt } = hashPassword('StrongPass!2026');
  assert.equal(verifyPassword('StrongPass!2026', hash, salt), true);
  assert.equal(verifyPassword('WrongPass', hash, salt), false);

  const secret = 'ephemeral_signing_secret';
  const token = createSignedToken({ role: 'admin' }, secret, 60);
  const decoded = verifySignedToken(token, secret);
  assert.equal(decoded?.role, 'admin');
  assert.equal(verifySignedToken(token + 'x', secret), null);

  const expired = createSignedToken({ role: 'admin' }, secret, -5);
  assert.equal(verifySignedToken(expired, secret), null);
});

test('computeAdminMetrics and formatNaira calculate revenue accurately', () => {
  const db = createInitialDatabase();
  const metrics = computeAdminMetrics(db, {
    paystackConfigured: false,
    paystackMode: 'unconfigured',
    emailConfigured: false,
  });

  assert.equal(metrics.totalRevenueNaira, 75000);
  assert.equal(metrics.dailyRevenueNaira, 5000);
  assert.equal(metrics.weeklyRevenueNaira, 20000);
  assert.equal(metrics.monthlyRevenueNaira, 50000);
  assert.equal(metrics.paidOrdersCount, 3);
  assert.equal(metrics.pendingOrdersCount, 1);
  assert.equal(formatNaira(5000), '₦5,000');
  assert.equal(formatNaira(50000), '₦50,000');
});
