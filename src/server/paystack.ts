export interface PaystackInitResponse {
  mode: 'live' | 'test_unconfigured';
  authorizationUrl: string | null;
  accessCode: string | null;
  reference: string;
  message: string;
}

export interface PaystackVerifyResponse {
  verified: boolean;
  status: 'success' | 'pending' | 'failed' | 'unconfigured';
  amountKobo?: number;
  currency?: string;
  channel?: string;
  message: string;
}

export function getPaystackKeyMode(): 'live' | 'test' | 'unconfigured' {
  const key = (process.env.PAYSTACK_SECRET_KEY ?? '').trim();
  if (!key) return 'unconfigured';
  if (key.startsWith('sk_live_')) return 'live';
  if (key.startsWith('sk_test_')) return 'test';
  return 'unconfigured';
}

export function isPaystackConfigured(): boolean {
  return getPaystackKeyMode() !== 'unconfigured';
}

export async function initializePaystackBankTransfer(params: {
  email: string;
  amountKobo: number;
  reference: string;
  customerName: string;
  whatsappNumber: string;
  planId: string;
  callbackUrl: string;
}): Promise<PaystackInitResponse> {
  const secretKey = (process.env.PAYSTACK_SECRET_KEY ?? '').trim();
  if (!isPaystackConfigured()) {
    return {
      mode: 'test_unconfigured',
      authorizationUrl: null,
      accessCode: null,
      reference: params.reference,
      message:
        'Paystack secret key is not configured yet. Your order reference has been reserved, and no key will be delivered until a verified Paystack webhook or server check confirms payment.',
    };
  }

  const response = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: params.email,
      amount: params.amountKobo,
      currency: 'NGN',
      reference: params.reference,
      channels: ['bank_transfer'],
      callback_url: params.callbackUrl,
      metadata: {
        customer_name: params.customerName,
        whatsapp_number: params.whatsappNumber,
        plan_id: params.planId,
        payment_method: 'bank_transfer',
      },
    }),
  });

  const payload = (await response.json().catch(() => null)) as {
    status?: boolean;
    message?: string;
    data?: {
      authorization_url?: string;
      access_code?: string;
      reference?: string;
    };
  } | null;

  if (!response.ok || !payload?.status || !payload.data?.authorization_url) {
    throw new Error(payload?.message || 'Unable to initialize Paystack Bank Transfer transaction.');
  }

  return {
    mode: 'live',
    authorizationUrl: payload.data.authorization_url,
    accessCode: payload.data.access_code ?? null,
    reference: payload.data.reference ?? params.reference,
    message: 'Paystack Bank Transfer session initialized.',
  };
}

export async function verifyPaystackTransaction(reference: string): Promise<PaystackVerifyResponse> {
  const secretKey = (process.env.PAYSTACK_SECRET_KEY ?? '').trim();
  if (!isPaystackConfigured()) {
    return {
      verified: false,
      status: 'unconfigured',
      message:
        'PAYSTACK_SECRET_KEY is not configured on the server. Add your Paystack key in Settings → Secrets to enable live transaction verification.',
    };
  }

  const encodedRef = encodeURIComponent(reference);
  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodedRef}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${secretKey}`,
    },
  });

  const payload = (await response.json().catch(() => null)) as {
    status?: boolean;
    message?: string;
    data?: {
      status?: string;
      amount?: number;
      currency?: string;
      channel?: string;
    };
  } | null;

  if (!response.ok || !payload?.status || !payload.data) {
    return {
      verified: false,
      status: 'pending',
      message: payload?.message || 'Payment has not been confirmed by Paystack yet.',
    };
  }

  const txStatus = (payload.data.status ?? '').toLowerCase();
  if (txStatus === 'success') {
    return {
      verified: true,
      status: 'success',
      amountKobo: payload.data.amount,
      currency: payload.data.currency,
      channel: payload.data.channel,
      message: 'Payment verified directly with Paystack.',
    };
  }

  if (txStatus === 'failed' || txStatus === 'abandoned' || txStatus === 'reversed') {
    return {
      verified: false,
      status: 'failed',
      message: `Paystack reports transaction status: ${txStatus}.`,
    };
  }

  return {
    verified: false,
    status: 'pending',
    message: 'Waiting for Paystack Bank Transfer confirmation.',
  };
}
