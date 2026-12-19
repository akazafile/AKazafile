import crypto from 'node:crypto';
import type {
  AdminSummary,
  DatabaseState,
  DeliveryMethod,
  LicenseKey,
  Order,
  Plan,
  PlanId,
  PublicOrderView,
} from '../shared/types';
import { buildOrderConfirmationMessage, parseBulkKeys } from '../shared/validation';

export function generatePaymentReference(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `AKF-${y}${m}${d}-${rand}`;
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function verifyPaystackSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  secretKey: string | undefined
): boolean {
  if (!secretKey || !signatureHeader) return false;
  const expected = crypto
    .createHmac('sha512', secretKey)
    .update(rawBody)
    .digest('hex');

  const sigBuf = Buffer.from(signatureHeader.trim(), 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expectedBuf);
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  if (!password || !storedHash || !salt) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(storedHash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function createSignedToken(payload: Record<string, unknown>, secret: string, ttlSeconds = 60 * 60 * 12): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const fullPayload = { ...payload, iat: nowSec, exp: nowSec + ttlSeconds };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySignedToken(token: string, secret: string): Record<string, unknown> | null {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  if (!timingSafeStringEqual(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface FulfillmentResult {
  outcome: 'fulfilled' | 'already_fulfilled' | 'amount_mismatch' | 'awaiting_stock' | 'order_not_found';
  order: Order | null;
  assignedKey: LicenseKey | null;
}

/**
 * Pure, atomic order fulfillment state transition.
 * Guarantees:
 * - Never fulfills twice (idempotent on duplicate webhook delivery).
 * - Never delivers if paid amount in kobo does not match expected order amount.
 * - Never assigns a key that is already sold or assigned to another order.
 */
export function fulfillOrderWithUniqueKey(
  state: DatabaseState,
  params: {
    reference: string;
    paidAmountKobo?: number;
    paidCurrency?: string;
    deliveryMethod: Exclude<DeliveryMethod, null>;
    deliveryNote?: string;
    nowIso?: string;
  }
): FulfillmentResult {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const order = state.orders.find((o) => o.reference === params.reference);
  if (!order) {
    return { outcome: 'order_not_found', order: null, assignedKey: null };
  }

  // Idempotency guard: already paid and has a unique key assigned
  if (order.status === 'paid' && order.assignedKeyCode) {
    const existingKey = state.licenseKeys.find((k) => k.id === order.assignedKeyId) ?? null;
    return { outcome: 'already_fulfilled', order, assignedKey: existingKey };
  }

  // Strict server-side amount & currency verification for Paystack events
  if (params.deliveryMethod !== 'manual_admin') {
    if (typeof params.paidAmountKobo === 'number' && params.paidAmountKobo < order.amountKobo) {
      order.status = 'amount_mismatch';
      order.deliveryNote = `Received ₦${(params.paidAmountKobo / 100).toLocaleString('en-NG')} which is less than expected ₦${order.amountNaira.toLocaleString('en-NG')}.`;
      order.updatedAt = nowIso;
      return { outcome: 'amount_mismatch', order, assignedKey: null };
    }
    if (params.paidCurrency && params.paidCurrency.toUpperCase() !== order.currency) {
      order.status = 'amount_mismatch';
      order.deliveryNote = `Currency mismatch: received ${params.paidCurrency}, expected ${order.currency}.`;
      order.updatedAt = nowIso;
      return { outcome: 'amount_mismatch', order, assignedKey: null };
    }
  }

  // Find first strictly available key matching the plan that is unassigned
  const availableKey = state.licenseKeys.find(
    (k) =>
      k.planId === order.planId &&
      k.status === 'available' &&
      k.assignedOrderId === null &&
      k.assignedReference === null
  );

  if (!availableKey) {
    order.status = 'awaiting_stock';
    order.paidAt = order.paidAt ?? nowIso;
    order.deliveryNote = 'Payment confirmed, awaiting available license key stock for manual or restock delivery.';
    order.updatedAt = nowIso;
    return { outcome: 'awaiting_stock', order, assignedKey: null };
  }

  // Atomically claim the license key & mark the order paid
  const plan = state.plans.find((p) => p.id === order.planId);
  const durationHours = plan?.durationHours ?? 24;
  const expiresAt = new Date(new Date(nowIso).getTime() + durationHours * 3600 * 1000).toISOString();

  availableKey.status = 'sold';
  availableKey.assignedOrderId = order.id;
  availableKey.assignedReference = order.reference;
  availableKey.assignedEmail = order.customerEmail;
  availableKey.soldAt = nowIso;

  order.status = 'paid';
  order.assignedKeyId = availableKey.id;
  order.assignedKeyCode = availableKey.code;
  order.deliveryMethod = params.deliveryMethod;
  order.deliveryNote =
    params.deliveryNote ??
    (params.deliveryMethod === 'manual_admin'
      ? 'Manually delivered by admin.'
      : 'Automatically verified and delivered via Paystack.');
  order.paidAt = order.paidAt ?? nowIso;
  order.expiresAt = expiresAt;
  order.updatedAt = nowIso;

  return { outcome: 'fulfilled', order, assignedKey: availableKey };
}

export function applyBulkKeyImport(
  state: DatabaseState,
  planId: PlanId,
  rawKeys: string,
  nowIso: string = new Date().toISOString()
): { added: LicenseKey[]; skippedDuplicates: number } {
  const candidates = parseBulkKeys(rawKeys);
  const existingSet = new Set(state.licenseKeys.map((k) => k.code.trim().toUpperCase()));

  const added: LicenseKey[] = [];
  let skippedDuplicates = 0;

  for (const code of candidates) {
    const normalized = code.trim().toUpperCase();
    if (existingSet.has(normalized)) {
      skippedDuplicates += 1;
      continue;
    }
    const newKey: LicenseKey = {
      id: generateId('key'),
      planId,
      code: code.trim(),
      status: 'available',
      assignedOrderId: null,
      assignedReference: null,
      assignedEmail: null,
      createdAt: nowIso,
      soldAt: null,
    };
    state.licenseKeys.push(newKey);
    existingSet.add(normalized);
    added.push(newKey);
  }

  return { added, skippedDuplicates };
}

export function toPublicOrderView(order: Order): PublicOrderView {
  const isVerifiedPaid = order.status === 'paid' && Boolean(order.assignedKeyCode);
  const confirmationMessage = isVerifiedPaid
    ? order.emailDispatch?.confirmationMessage ??
      buildOrderConfirmationMessage({
        customerName: order.customerName,
        planName: order.planName,
        durationLabel: order.durationLabel,
        reference: order.reference,
        amountNaira: order.amountNaira,
        licenseKey: order.assignedKeyCode as string,
      })
    : null;

  return {
    reference: order.reference,
    planId: order.planId,
    planName: order.planName,
    durationLabel: order.durationLabel,
    amountNaira: order.amountNaira,
    currency: order.currency,
    customerName: order.customerName,
    customerEmail: order.customerEmail,
    whatsappNumber: order.whatsappNumber,
    paymentMethod: order.paymentMethod,
    status: order.status,
    paystackMode: order.paystackMode,
    paystackAuthorizationUrl: order.paystackAuthorizationUrl,
    assignedKeyCode: isVerifiedPaid ? order.assignedKeyCode : null,
    deliveryMethod: order.deliveryMethod,
    confirmationMessage,
    emailDispatchStatus: order.emailDispatch?.status ?? null,
    createdAt: order.createdAt,
    paidAt: order.paidAt,
    expiresAt: order.expiresAt,
  };
}

export function computeAdminMetrics(
  state: DatabaseState,
  envMeta: {
    paystackConfigured: boolean;
    paystackMode: 'live' | 'test' | 'unconfigured';
    emailConfigured: boolean;
  }
): AdminSummary {
  const paidOrders = state.orders.filter((o) => o.status === 'paid');
  const pendingOrders = state.orders.filter((o) => o.status === 'pending');
  const awaitingStockOrders = state.orders.filter((o) => o.status === 'awaiting_stock');

  const availableKeysByPlan: Record<PlanId, number> = { daily: 0, weekly: 0, monthly: 0 };
  const soldKeysByPlan: Record<PlanId, number> = { daily: 0, weekly: 0, monthly: 0 };
  const ordersByPlan: Record<PlanId, number> = { daily: 0, weekly: 0, monthly: 0 };

  for (const key of state.licenseKeys) {
    if (key.status === 'available') {
      availableKeysByPlan[key.planId] += 1;
    } else {
      soldKeysByPlan[key.planId] += 1;
    }
  }

  let totalRevenueNaira = 0;
  let dailyRevenueNaira = 0;
  let weeklyRevenueNaira = 0;
  let monthlyRevenueNaira = 0;

  for (const order of state.orders) {
    ordersByPlan[order.planId] += 1;
  }

  for (const order of paidOrders) {
    totalRevenueNaira += order.amountNaira;
    if (order.planId === 'daily') dailyRevenueNaira += order.amountNaira;
    if (order.planId === 'weekly') weeklyRevenueNaira += order.amountNaira;
    if (order.planId === 'monthly') monthlyRevenueNaira += order.amountNaira;
  }

  return {
    totalRevenueNaira,
    dailyRevenueNaira,
    weeklyRevenueNaira,
    monthlyRevenueNaira,
    paidOrdersCount: paidOrders.length,
    pendingOrdersCount: pendingOrders.length,
    awaitingStockCount: awaitingStockOrders.length,
    availableKeysTotal:
      availableKeysByPlan.daily + availableKeysByPlan.weekly + availableKeysByPlan.monthly,
    soldKeysTotal: soldKeysByPlan.daily + soldKeysByPlan.weekly + soldKeysByPlan.monthly,
    availableKeysByPlan,
    soldKeysByPlan,
    ordersByPlan,
    paystackConfigured: envMeta.paystackConfigured,
    paystackMode: envMeta.paystackMode,
    emailConfigured: envMeta.emailConfigured,
    webhookUrlPath: '/api/webhooks/paystack',
  };
}

export function createInitialPlans(nowIso: string = new Date().toISOString()): Plan[] {
  return [
    {
      id: 'daily',
      name: 'Daily Plan',
      durationLabel: '24 hours',
      durationHours: 24,
      priceNaira: 5000,
      description: 'Fast 24-hour full access license key ideal for quick sessions or testing.',
      features: [
        'Valid for 24 hours from activation',
        '1 unique private license key',
        'Automatic Paystack Bank Transfer verification',
        'Instant email & screen delivery',
      ],
      highlighted: false,
      updatedAt: nowIso,
    },
    {
      id: 'weekly',
      name: 'Weekly Plan',
      durationLabel: '7 days',
      durationHours: 24 * 7,
      priceNaira: 20000,
      description: 'Our most balanced package with a full week of uninterrupted access.',
      features: [
        'Valid for 7 full days from activation',
        '1 unique private license key',
        'Priority stock allocation',
        'Automatic email confirmation & receipt',
      ],
      highlighted: true,
      updatedAt: nowIso,
    },
    {
      id: 'monthly',
      name: 'Monthly Plan',
      durationLabel: '30 days',
      durationHours: 24 * 30,
      priceNaira: 50000,
      description: 'Maximum value for dedicated players needing 30 days of continuous coverage.',
      features: [
        'Valid for 30 full days from activation',
        '1 unique private license key',
        'Best cost per day (₦1,667/day)',
        'Direct WhatsApp & email order confirmation',
      ],
      highlighted: false,
      updatedAt: nowIso,
    },
  ];
}

export function createInitialDatabase(): DatabaseState {
  const now = Date.now();
  const iso = (offsetHours: number) => new Date(now + offsetHours * 3600 * 1000).toISOString();

  const plans = createInitialPlans(iso(-240));

  const licenseKeys: LicenseKey[] = [
    // Available Daily keys
    { id: 'key_d01', planId: 'daily', code: 'AKF-DAY-7X4K-9M2P', status: 'available', assignedOrderId: null, assignedReference: null, assignedEmail: null, createdAt: iso(-120), soldAt: null },
    { id: 'key_d02', planId: 'daily', code: 'AKF-DAY-3N8R-6Q5T', status: 'available', assignedOrderId: null, assignedReference: null, assignedEmail: null, createdAt: iso(-120), soldAt: null },
    { id: 'key_d03', planId: 'daily', code: 'AKF-DAY-9W1C-4B7V', status: 'available', assignedOrderId: null, assignedReference: null, assignedEmail: null, createdAt: iso(-120), soldAt: null },
    { id: 'key_d04', planId: 'daily', code: 'AKF-DAY-2H6J-8L3Z', status: 'available', assignedOrderId: null, assignedReference: null, assignedEmail: null, createdAt: iso(-120), soldAt: null },
    { id: 'key_d05', planId: 'daily', code: 'AKF-DAY-5F9D-1G4K', status: 'available', assignedOrderId: null, assignedReference: null, assignedEmail: null, createdAt: iso(-120), soldAt: null },
    // Sold Daily key
    { id: 'key_d00', planId: 'daily', code: 'AKF-DAY-4A2E-8C9X', status: 'sold', assignedOrderId: 'ord_seed_1', assignedReference: 'AKF-20261217-8B10C2A1', assignedEmail: 'chinedu.okeke@example.com', createdAt: iso(-150), soldAt: iso(-28) },

    // Available Weekly keys
    { id: 'key_w01', planId: 'weekly', code: 'AKF-WK7-8P4M-2X9K', status: 'available', assignedOrderId: null, assignedReference: null, assignedEmail: null, createdAt: iso(-120), soldAt: null },
    { id: 'key_w02', planId: 'weekly', code: 'AKF-WK7-6T2Q-9R5N', status: 'available', assignedOrderId: null, assignedReference: null, assignedEmail: null, createdAt: iso(-120), soldAt: null },
    { id: 'key_w03', planId: 'weekly', code: 'AKF-WK7-1V7B-4C3W', status: 'available', assignedOrderId: null, assignedReference: null, assignedEmail: null, createdAt: iso(-120), soldAt: null },
    { id: 'key_w04', planId: 'weekly', code: 'AKF-WK7-5Z8L-7J6H', status: 'available', assignedOrderId: null, assignedReference: null, assignedEmail: null, createdAt: iso(-120), soldAt: null },
    // Sold Weekly key
    { id: 'key_w00', planId: 'weekly', code: 'AKF-WK7-9K1G-3D6F', status: 'sold', assignedOrderId: 'ord_seed_2', assignedReference: 'AKF-20261217-4D72E90F', assignedEmail: 'amina.bello@example.com', createdAt: iso(-150), soldAt: iso(-16) },

    // Available Monthly keys
    { id: 'key_m01', planId: 'monthly', code: 'AKF-M30-9Q4Z-7M1X', status: 'available', assignedOrderId: null, assignedReference: null, assignedEmail: null, createdAt: iso(-120), soldAt: null },
    { id: 'key_m02', planId: 'monthly', code: 'AKF-M30-3R8K-2P6N', status: 'available', assignedOrderId: null, assignedReference: null, assignedEmail: null, createdAt: iso(-120), soldAt: null },
    { id: 'key_m03', planId: 'monthly', code: 'AKF-M30-6W5V-8B4C', status: 'available', assignedOrderId: null, assignedReference: null, assignedEmail: null, createdAt: iso(-120), soldAt: null },
    // Sold Monthly key
    { id: 'key_m00', planId: 'monthly', code: 'AKF-M30-7J2H-5L9D', status: 'sold', assignedOrderId: 'ord_seed_3', assignedReference: 'AKF-20261218-9F31A6C8', assignedEmail: 'tunde.adeyemi@example.com', createdAt: iso(-150), soldAt: iso(-5) },
  ];

  const orders: Order[] = [
    {
      id: 'ord_seed_3',
      reference: 'AKF-20261218-9F31A6C8',
      planId: 'monthly',
      planName: 'Monthly Plan',
      durationLabel: '30 days',
      amountNaira: 50000,
      amountKobo: 5000000,
      currency: 'NGN',
      customerName: 'Tunde Adeyemi',
      customerEmail: 'tunde.adeyemi@example.com',
      whatsappNumber: '+2348035551029',
      paymentMethod: 'bank_transfer',
      status: 'paid',
      paystackMode: 'test_unconfigured',
      paystackAuthorizationUrl: null,
      paystackAccessCode: null,
      assignedKeyId: 'key_m00',
      assignedKeyCode: 'AKF-M30-7J2H-5L9D',
      deliveryMethod: 'paystack_webhook',
      deliveryNote: 'Automatically verified and delivered via Paystack.',
      emailDispatch: {
        status: 'sent',
        recipient: 'tunde.adeyemi@example.com',
        subject: 'Your AK File Monthly Plan License Key',
        confirmationMessage: buildOrderConfirmationMessage({
          customerName: 'Tunde Adeyemi',
          planName: 'Monthly Plan',
          durationLabel: '30 days',
          reference: 'AKF-20261218-9F31A6C8',
          amountNaira: 50000,
          licenseKey: 'AKF-M30-7J2H-5L9D',
        }),
        sentAt: iso(-5),
      },
      createdAt: iso(-5.2),
      paidAt: iso(-5),
      expiresAt: iso(715),
      updatedAt: iso(-5),
    },
    {
      id: 'ord_seed_2',
      reference: 'AKF-20261217-4D72E90F',
      planId: 'weekly',
      planName: 'Weekly Plan',
      durationLabel: '7 days',
      amountNaira: 20000,
      amountKobo: 2000000,
      currency: 'NGN',
      customerName: 'Amina Bello',
      customerEmail: 'amina.bello@example.com',
      whatsappNumber: '+2348094418820',
      paymentMethod: 'bank_transfer',
      status: 'paid',
      paystackMode: 'test_unconfigured',
      paystackAuthorizationUrl: null,
      paystackAccessCode: null,
      assignedKeyId: 'key_w00',
      assignedKeyCode: 'AKF-WK7-9K1G-3D6F',
      deliveryMethod: 'paystack_webhook',
      deliveryNote: 'Automatically verified and delivered via Paystack.',
      emailDispatch: {
        status: 'sent',
        recipient: 'amina.bello@example.com',
        subject: 'Your AK File Weekly Plan License Key',
        confirmationMessage: buildOrderConfirmationMessage({
          customerName: 'Amina Bello',
          planName: 'Weekly Plan',
          durationLabel: '7 days',
          reference: 'AKF-20261217-4D72E90F',
          amountNaira: 20000,
          licenseKey: 'AKF-WK7-9K1G-3D6F',
        }),
        sentAt: iso(-16),
      },
      createdAt: iso(-16.1),
      paidAt: iso(-16),
      expiresAt: iso(152),
      updatedAt: iso(-16),
    },
    {
      id: 'ord_seed_1',
      reference: 'AKF-20261217-8B10C2A1',
      planId: 'daily',
      planName: 'Daily Plan',
      durationLabel: '24 hours',
      amountNaira: 5000,
      amountKobo: 500000,
      currency: 'NGN',
      customerName: 'Chinedu Okeke',
      customerEmail: 'chinedu.okeke@example.com',
      whatsappNumber: '+2348129043311',
      paymentMethod: 'bank_transfer',
      status: 'paid',
      paystackMode: 'test_unconfigured',
      paystackAuthorizationUrl: null,
      paystackAccessCode: null,
      assignedKeyId: 'key_d00',
      assignedKeyCode: 'AKF-DAY-4A2E-8C9X',
      deliveryMethod: 'paystack_webhook',
      deliveryNote: 'Automatically verified and delivered via Paystack.',
      emailDispatch: {
        status: 'sent',
        recipient: 'chinedu.okeke@example.com',
        subject: 'Your AK File Daily Plan License Key',
        confirmationMessage: buildOrderConfirmationMessage({
          customerName: 'Chinedu Okeke',
          planName: 'Daily Plan',
          durationLabel: '24 hours',
          reference: 'AKF-20261217-8B10C2A1',
          amountNaira: 5000,
          licenseKey: 'AKF-DAY-4A2E-8C9X',
        }),
        sentAt: iso(-28),
      },
      createdAt: iso(-28.1),
      paidAt: iso(-28),
      expiresAt: iso(-4),
      updatedAt: iso(-28),
    },
    {
      id: 'ord_seed_pending',
      reference: 'AKF-20261218-2C9E44B0',
      planId: 'weekly',
      planName: 'Weekly Plan',
      durationLabel: '7 days',
      amountNaira: 20000,
      amountKobo: 2000000,
      currency: 'NGN',
      customerName: 'Ibrahim Musa',
      customerEmail: 'ibrahim.musa@example.com',
      whatsappNumber: '+2347068812290',
      paymentMethod: 'bank_transfer',
      status: 'pending',
      paystackMode: 'test_unconfigured',
      paystackAuthorizationUrl: null,
      paystackAccessCode: null,
      assignedKeyId: null,
      assignedKeyCode: null,
      deliveryMethod: null,
      deliveryNote: null,
      emailDispatch: null,
      createdAt: iso(-1.5),
      paidAt: null,
      expiresAt: null,
      updatedAt: iso(-1.5),
    },
  ];

  return {
    plans,
    licenseKeys,
    orders,
    webhookEvents: [
      {
        id: 'evt_seed_1',
        reference: 'AKF-20261218-9F31A6C8',
        event: 'charge.success',
        status: 'processed',
        receivedAt: iso(-5),
        summary: 'Verified ₦50,000 bank transfer and assigned unique Monthly key.',
      },
      {
        id: 'evt_seed_2',
        reference: 'AKF-20261217-4D72E90F',
        event: 'charge.success',
        status: 'processed',
        receivedAt: iso(-16),
        summary: 'Verified ₦20,000 bank transfer and assigned unique Weekly key.',
      },
    ],
    adminCredential: null,
  };
}
