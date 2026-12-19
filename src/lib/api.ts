import type {
  AdminSummary,
  CheckoutFormInput,
  LicenseKey,
  Order,
  Plan,
  PlanId,
  PublicOrderView,
  PublicPlan,
} from '../shared/types';

export interface PlansResponse {
  plans: PublicPlan[];
  paystackConfigured: boolean;
  paystackMode: 'live' | 'test' | 'unconfigured';
  supportWhatsapp: string | null;
}

export interface AdminAuthStatus {
  configuredByEnv: boolean;
  claimed: boolean;
  requiresSetup: boolean;
}

export interface AdminOverviewResponse {
  summary: AdminSummary;
  plans: Plan[];
  orders: Order[];
  licenseKeys: LicenseKey[];
  webhookEvents: Array<{
    id: string;
    reference: string;
    event: string;
    status: 'processed' | 'ignored_duplicate' | 'rejected_mismatch' | 'unmatched_order';
    receivedAt: string;
    summary: string;
  }>;
}

async function parseJsonOrThrow<T>(response: Response): Promise<T> {
  const data = (await response.json().catch(() => ({}))) as T & { error?: string; fieldErrors?: Record<string, string> };
  if (!response.ok) {
    const err = new Error(data.error || `Request failed (${response.status})`) as Error & {
      status?: number;
      fieldErrors?: Record<string, string>;
    };
    err.status = response.status;
    err.fieldErrors = data.fieldErrors;
    throw err;
  }
  return data;
}

export async function fetchPlans(): Promise<PlansResponse> {
  const res = await fetch('/api/plans');
  return parseJsonOrThrow<PlansResponse>(res);
}

export async function createCheckoutOrder(input: CheckoutFormInput): Promise<{
  order: PublicOrderView;
  message: string;
}> {
  const res = await fetch('/api/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

export async function lookupOrder(reference: string, email: string): Promise<{ order: PublicOrderView }> {
  const params = new URLSearchParams({ email: email.trim().toLowerCase() });
  const res = await fetch(`/api/orders/${encodeURIComponent(reference.trim().toUpperCase())}?${params.toString()}`);
  return parseJsonOrThrow(res);
}

export async function verifyOrderPayment(
  reference: string,
  email: string
): Promise<{
  verified: boolean;
  status?: string;
  order: PublicOrderView;
  message: string;
}> {
  const res = await fetch(`/api/orders/${encodeURIComponent(reference.trim().toUpperCase())}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim().toLowerCase() }),
  });
  return parseJsonOrThrow(res);
}

export async function fetchAdminAuthStatus(): Promise<AdminAuthStatus> {
  const res = await fetch('/api/admin/auth/status');
  return parseJsonOrThrow<AdminAuthStatus>(res);
}

export async function setupAdminPassword(password: string): Promise<{ token: string; message: string }> {
  const res = await fetch('/api/admin/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  return parseJsonOrThrow(res);
}

export async function loginAdmin(password: string): Promise<{ token: string }> {
  const res = await fetch('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  return parseJsonOrThrow(res);
}

export async function fetchAdminOverview(token: string): Promise<AdminOverviewResponse> {
  const res = await fetch('/api/admin/overview', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<AdminOverviewResponse>(res);
}

export async function addSingleLicenseKey(
  token: string,
  planId: PlanId,
  code: string
): Promise<{ key: LicenseKey; addedCount: number }> {
  const res = await fetch('/api/admin/keys', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ planId, code }),
  });
  return parseJsonOrThrow(res);
}

export async function uploadBulkLicenseKeys(
  token: string,
  planId: PlanId,
  rawKeys: string
): Promise<{ addedCount: number; skippedDuplicates: number; keys: LicenseKey[] }> {
  const res = await fetch('/api/admin/keys/bulk', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ planId, rawKeys }),
  });
  return parseJsonOrThrow(res);
}

export async function deleteAvailableKey(token: string, keyId: string): Promise<{ deleted: boolean }> {
  const res = await fetch(`/api/admin/keys/${encodeURIComponent(keyId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow(res);
}

export async function manualDeliverOrderKey(
  token: string,
  orderId: string,
  note?: string
): Promise<{ order: Order; assignedKeyCode: string }> {
  const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/deliver`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ note: note ?? '' }),
  });
  return parseJsonOrThrow(res);
}

export async function updatePlanPricing(
  token: string,
  planId: PlanId,
  priceNaira: number,
  description?: string
): Promise<{ plan: Plan }> {
  const res = await fetch(`/api/admin/plans/${encodeURIComponent(planId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ priceNaira, description }),
  });
  return parseJsonOrThrow(res);
}
