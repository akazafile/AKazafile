import type { CheckoutFormInput, PlanId } from './types';

export const VALID_PLAN_IDS: ReadonlyArray<PlanId> = ['daily', 'weekly', 'monthly'];

export function isValidPlanId(value: unknown): value is PlanId {
  return typeof value === 'string' && VALID_PLAN_IDS.includes(value as PlanId);
}

export function formatNaira(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `₦${safeAmount.toLocaleString('en-NG')}`;
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-NG', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  if (trimmed.length < 5 || trimmed.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function normalizeWhatsapp(raw: string): string {
  return raw.replace(/[^\d+]/g, '').trim();
}

export function isValidWhatsapp(raw: string): boolean {
  const normalized = normalizeWhatsapp(raw);
  const digitsOnly = normalized.replace(/\D/g, '');
  return digitsOnly.length >= 10 && digitsOnly.length <= 15;
}

export function validateCheckoutInput(input: Partial<CheckoutFormInput>): {
  valid: boolean;
  errors: Record<string, string>;
  sanitized?: CheckoutFormInput;
} {
  const errors: Record<string, string> = {};

  const planId = input.planId;
  if (!isValidPlanId(planId)) {
    errors.planId = 'Please select a valid subscription plan.';
  }

  const customerName = (input.customerName ?? '').trim();
  if (customerName.length < 2) {
    errors.customerName = 'Enter your full name (at least 2 characters).';
  } else if (customerName.length > 100) {
    errors.customerName = 'Name must be 100 characters or fewer.';
  }

  const customerEmail = (input.customerEmail ?? '').trim().toLowerCase();
  if (!isValidEmail(customerEmail)) {
    errors.customerEmail = 'Enter a valid email address to receive your license key.';
  }

  const whatsappRaw = (input.whatsappNumber ?? '').trim();
  if (!isValidWhatsapp(whatsappRaw)) {
    errors.whatsappNumber = 'Enter a valid WhatsApp number (10 to 15 digits).';
  }

  const paymentMethod = input.paymentMethod ?? 'bank_transfer';
  if (paymentMethod !== 'bank_transfer') {
    errors.paymentMethod = 'Only Paystack Bank Transfer is currently supported.';
  }

  if (Object.keys(errors).length > 0 || !planId) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: {},
    sanitized: {
      planId,
      customerName,
      customerEmail,
      whatsappNumber: normalizeWhatsapp(whatsappRaw),
      paymentMethod: 'bank_transfer',
    },
  };
}

export function parseBulkKeys(rawText: string): string[] {
  const tokens = rawText
    .split(/[\r\n,;]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length >= 4 && entry.length <= 128);

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const token of tokens) {
    const fingerprint = token.toUpperCase();
    if (!seen.has(fingerprint)) {
      seen.add(fingerprint);
      unique.push(token);
    }
  }
  return unique;
}

export function buildOrderConfirmationMessage(params: {
  customerName: string;
  planName: string;
  durationLabel: string;
  reference: string;
  amountNaira: number;
  licenseKey: string;
}): string {
  return `Hi ${params.customerName}, your AK File payment (${formatNaira(params.amountNaira)}, Ref: ${params.reference}) has been confirmed. Your unique ${params.planName} (${params.durationLabel}) license key is: ${params.licenseKey}. Keep this key private and do not share it.`;
}

export function isValidSafeUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
