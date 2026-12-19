export type PlanId = 'daily' | 'weekly' | 'monthly';

export interface Plan {
  id: PlanId;
  name: string;
  durationLabel: string;
  durationHours: number;
  priceNaira: number;
  description: string;
  features: string[];
  highlighted?: boolean;
  updatedAt: string;
}

export interface PublicPlan extends Plan {
  availableKeys: number;
}

export type KeyStatus = 'available' | 'sold';

export interface LicenseKey {
  id: string;
  planId: PlanId;
  code: string;
  status: KeyStatus;
  assignedOrderId: string | null;
  assignedReference: string | null;
  assignedEmail: string | null;
  createdAt: string;
  soldAt: string | null;
}

export type OrderStatus = 'pending' | 'paid' | 'failed' | 'amount_mismatch' | 'awaiting_stock';

export type PaymentMethod = 'bank_transfer';

export type DeliveryMethod = 'paystack_webhook' | 'paystack_verify' | 'manual_admin' | null;

export interface EmailDispatchRecord {
  status: 'sent' | 'queued_no_provider' | 'failed';
  recipient: string;
  subject: string;
  confirmationMessage: string;
  sentAt: string;
  providerMessage?: string;
}

export interface Order {
  id: string;
  reference: string;
  planId: PlanId;
  planName: string;
  durationLabel: string;
  amountNaira: number;
  amountKobo: number;
  currency: 'NGN';
  customerName: string;
  customerEmail: string;
  whatsappNumber: string;
  paymentMethod: PaymentMethod;
  status: OrderStatus;
  paystackMode: 'live' | 'test_unconfigured';
  paystackAuthorizationUrl: string | null;
  paystackAccessCode: string | null;
  assignedKeyId: string | null;
  assignedKeyCode: string | null;
  deliveryMethod: DeliveryMethod;
  deliveryNote: string | null;
  emailDispatch: EmailDispatchRecord | null;
  createdAt: string;
  paidAt: string | null;
  expiresAt: string | null;
  updatedAt: string;
}

export interface PublicOrderView {
  reference: string;
  planId: PlanId;
  planName: string;
  durationLabel: string;
  amountNaira: number;
  currency: 'NGN';
  customerName: string;
  customerEmail: string;
  whatsappNumber: string;
  paymentMethod: PaymentMethod;
  status: OrderStatus;
  paystackMode: 'live' | 'test_unconfigured';
  paystackAuthorizationUrl: string | null;
  assignedKeyCode: string | null;
  deliveryMethod: DeliveryMethod;
  confirmationMessage: string | null;
  emailDispatchStatus: 'sent' | 'queued_no_provider' | 'failed' | null;
  createdAt: string;
  paidAt: string | null;
  expiresAt: string | null;
}

export interface AdminCredentialRecord {
  passwordHash: string;
  salt: string;
  claimedAt: string;
}

export interface DatabaseState {
  plans: Plan[];
  licenseKeys: LicenseKey[];
  orders: Order[];
  webhookEvents: Array<{
    id: string;
    reference: string;
    event: string;
    status: 'processed' | 'ignored_duplicate' | 'rejected_mismatch' | 'unmatched_order';
    receivedAt: string;
    summary: string;
  }>;
  adminCredential: AdminCredentialRecord | null;
}

export interface AdminSummary {
  totalRevenueNaira: number;
  dailyRevenueNaira: number;
  weeklyRevenueNaira: number;
  monthlyRevenueNaira: number;
  paidOrdersCount: number;
  pendingOrdersCount: number;
  awaitingStockCount: number;
  availableKeysTotal: number;
  soldKeysTotal: number;
  availableKeysByPlan: Record<PlanId, number>;
  soldKeysByPlan: Record<PlanId, number>;
  ordersByPlan: Record<PlanId, number>;
  paystackConfigured: boolean;
  paystackMode: 'live' | 'test' | 'unconfigured';
  emailConfigured: boolean;
  webhookUrlPath: string;
}

export interface CheckoutFormInput {
  planId: PlanId;
  customerName: string;
  customerEmail: string;
  whatsappNumber: string;
  paymentMethod: PaymentMethod;
}
