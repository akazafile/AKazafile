import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  KeyRound,
  Mail,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { lookupOrder, verifyOrderPayment } from '../lib/api';
import type { PublicOrderView } from '../shared/types';
import { formatDateTime, formatNaira, isValidSafeUrl } from '../shared/validation';

interface OrderStatusViewProps {
  initialOrder: PublicOrderView | null;
  initialMessage: string | null;
  initialReference?: string;
  initialEmail?: string;
  onOrderUpdated: (order: PublicOrderView) => void;
  onBackToPlans: () => void;
}

export function OrderStatusView({
  initialOrder,
  initialMessage,
  initialReference = '',
  initialEmail = '',
  onOrderUpdated,
  onBackToPlans,
}: OrderStatusViewProps) {
  const [order, setOrder] = useState<PublicOrderView | null>(initialOrder);
  const [refInput, setRefInput] = useState(initialOrder?.reference ?? initialReference);
  const [emailInput, setEmailInput] = useState(initialOrder?.customerEmail ?? initialEmail);
  const [statusMessage, setStatusMessage] = useState<string | null>(initialMessage);
  const [error, setError] = useState<string | null>(null);
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const handleCopy = async (text: string, field: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);

    const ref = refInput.trim();
    const email = emailInput.trim();
    if (!ref || !email) {
      setError('Enter both your payment reference (AKF-...) and the email used during checkout.');
      return;
    }

    setLoadingLookup(true);
    try {
      const res = await lookupOrder(ref, email);
      setOrder(res.order);
      onOrderUpdated(res.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to find that order.');
      setOrder(null);
    } finally {
      setLoadingLookup(false);
    }
  };

  const handleVerifyPayment = async () => {
    if (!order) return;
    setError(null);
    setVerifying(true);
    try {
      const res = await verifyOrderPayment(order.reference, order.customerEmail);
      setOrder(res.order);
      onOrderUpdated(res.order);
      setStatusMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify payment right now.');
    } finally {
      setVerifying(false);
    }
  };

  const isPaidWithKey = order?.status === 'paid' && Boolean(order.assignedKeyCode);
  const canOpenPaystack = Boolean(order && isValidSafeUrl(order.paystackAuthorizationUrl));

  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#F8FAFC]">
          Order Confirmation & Key Lookup
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          Track your Paystack Bank Transfer status or retrieve your delivered AK File license key using your payment reference and email.
        </p>
      </div>

      {/* Lookup Form */}
      <form
        onSubmit={handleLookup}
        className="mt-7 grid grid-cols-1 gap-4 rounded-2xl border border-slate-800/90 bg-[#0C121D] p-5 sm:grid-cols-12 sm:items-end"
      >
        <div className="sm:col-span-5">
          <label htmlFor="lookup-reference" className="block text-xs font-medium text-slate-300">
            Payment Reference
          </label>
          <input
            id="lookup-reference"
            type="text"
            placeholder="AKF-20261218-XXXX"
            value={refInput}
            onChange={(e) => setRefInput(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-700/90 bg-[#070B12] px-3.5 py-2.5 font-mono text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#38BDF8]"
          />
        </div>
        <div className="sm:col-span-5">
          <label htmlFor="lookup-email" className="block text-xs font-medium text-slate-300">
            Customer Email
          </label>
          <input
            id="lookup-email"
            type="email"
            placeholder="you@example.com"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-700/90 bg-[#070B12] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#38BDF8]"
          />
        </div>
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={loadingLookup}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#172338] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] border border-slate-700 hover:bg-[#1F2F4A] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            {loadingLookup ? 'Checking…' : 'Lookup'}
          </button>
        </div>
      </form>

      {error && (
        <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-950/30 p-4 text-sm text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {statusMessage && (
        <div className="mt-5 rounded-xl border border-[#38BDF8]/40 bg-[#0D1E2E] p-4 text-sm text-sky-100">
          {statusMessage}
        </div>
      )}

      {!order && !error && (
        <div className="mt-8 rounded-2xl border border-slate-800/70 bg-[#0A0F18] p-10 text-center">
          <KeyRound className="mx-auto h-10 w-10 text-slate-600" aria-hidden="true" />
          <h2 className="mt-4 font-display text-lg font-semibold text-[#F8FAFC]">
            Enter your order reference to view status
          </h2>
          <p className="mt-2 text-sm text-slate-400">
            For security, both the transaction reference and matching customer email are required before displaying license details.
          </p>
          <button
            type="button"
            onClick={onBackToPlans}
            className="mt-6 rounded-lg bg-[#F59E0B] px-5 py-2.5 text-sm font-semibold text-[#070B12] hover:bg-[#FBBF24] transition-colors cursor-pointer"
          >
            Browse Plans
          </button>
        </div>
      )}

      {order && (
        <section
          data-testid="order-status-panel"
          className="mt-8 rounded-2xl border border-slate-800/90 bg-[#0C121D] p-6 sm:p-8"
        >
          {/* Header Row */}
          <div className="flex flex-col gap-4 border-b border-slate-800/80 pb-6 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                {isPaidWithKey ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-400" aria-hidden="true" />
                ) : order.status === 'amount_mismatch' ? (
                  <ShieldAlert className="h-5 w-5 text-red-400" aria-hidden="true" />
                ) : (
                  <Clock className="h-5 w-5 text-[#F59E0B]" aria-hidden="true" />
                )}
                <h2 className="font-display text-2xl font-bold text-[#F8FAFC]">
                  {isPaidWithKey
                    ? 'Payment Confirmed — License Key Ready'
                    : order.status === 'awaiting_stock'
                      ? 'Payment Confirmed — Awaiting Stock'
                      : order.status === 'amount_mismatch'
                        ? 'Payment Amount Mismatch'
                        : 'Awaiting Paystack Bank Transfer Confirmation'}
                </h2>
              </div>
              <p className="mt-1.5 text-sm text-slate-400">
                {order.planName} ({order.durationLabel}) · {formatNaira(order.amountNaira)} · {order.customerEmail}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-sm font-semibold text-[#F8FAFC] tabular-nums">
                {order.reference}
              </span>
              <button
                type="button"
                aria-label="Copy payment reference"
                onClick={() => handleCopy(order.reference, 'ref')}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-[#070B12] text-slate-300 hover:text-[#F8FAFC] cursor-pointer"
              >
                {copiedField === 'ref' ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* License Key Reveal (Strictly Verified Paid Only) */}
          {isPaidWithKey && order.assignedKeyCode ? (
            <div className="mt-6 space-y-5">
              <div className="rounded-xl border border-[#38BDF8]/50 bg-[#070B12] p-5 sm:p-6">
                <p className="text-xs font-medium text-[#38BDF8]">Your Unique License Key</p>
                <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <code
                    data-testid="delivered-license-key"
                    className="font-mono text-2xl font-semibold tracking-wider text-[#F8FAFC] break-all tabular-nums"
                  >
                    {order.assignedKeyCode}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy(order.assignedKeyCode as string, 'key')}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#F59E0B] px-5 py-2.5 text-sm font-semibold text-[#070B12] hover:bg-[#FBBF24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedField === 'key' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    {copiedField === 'key' ? 'Copied Key' : 'Copy License Key'}
                  </button>
                </div>
                <p className="mt-3 text-xs text-slate-400">
                  Valid until {formatDateTime(order.expiresAt)} · Keep this key private; it is permanently assigned to this order.
                </p>
              </div>

              {order.confirmationMessage && (
                <div className="rounded-xl border border-slate-800 bg-[#101827] p-5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                    <Mail className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
                    Order Confirmation Message
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">
                    {order.confirmationMessage}
                  </p>
                  <p className="mt-2 text-xs text-slate-400">
                    Email status:{' '}
                    <span className="font-medium text-slate-200">
                      {order.emailDispatchStatus === 'sent'
                        ? `Sent to ${order.customerEmail}`
                        : order.emailDispatchStatus === 'queued_no_provider'
                          ? 'Confirmation recorded (configure email provider in Settings → Secrets for live SMTP delivery)'
                          : 'Recorded on receipt'}
                    </span>
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-6 space-y-5">
              <div className="rounded-xl border border-slate-800 bg-[#101827] p-5">
                <p className="text-sm font-semibold text-[#F8FAFC]">
                  No license key is released until Paystack confirms this payment
                </p>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  Unverified notifications and bank transfer screenshots cannot unlock a key. Once Paystack sends a verified <span className="font-mono text-xs text-[#38BDF8]">charge.success</span> webhook or server verification confirms your transfer of{' '}
                  <strong className="font-mono text-[#F8FAFC] tabular-nums">{formatNaira(order.amountNaira)}</strong>, your unique key will appear here and be sent to <strong>{order.customerEmail}</strong> immediately.
                </p>
                {order.paystackMode === 'test_unconfigured' && (
                  <p className="mt-3 text-xs text-[#F59E0B]">
                    Store note: Live Paystack keys are not configured in server secrets yet. Once <span className="font-mono">PAYSTACK_SECRET_KEY</span> is added, customers launch directly into Paystack Bank Transfer checkout.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {canOpenPaystack && (
                  <a
                    href={order.paystackAuthorizationUrl as string}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg bg-[#F59E0B] px-5 py-2.5 text-sm font-semibold text-[#070B12] hover:bg-[#FBBF24] transition-colors whitespace-nowrap"
                  >
                    Open Paystack Bank Transfer
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  </a>
                )}
                <button
                  type="button"
                  disabled={verifying}
                  onClick={handleVerifyPayment}
                  className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                    canOpenPaystack
                      ? 'border border-slate-700 bg-[#172338] text-[#F8FAFC] hover:bg-[#1E2E48]'
                      : 'bg-[#F59E0B] text-[#070B12] hover:bg-[#FBBF24]'
                  }`}
                >
                  <RefreshCw className={`h-4 w-4 ${verifying ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {verifying ? 'Checking Paystack…' : 'Verify Payment Status'}
                </button>
              </div>
            </div>
          )}

          {/* Metadata Summary */}
          <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-slate-800/80 pt-6 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-slate-500">Customer Name</dt>
              <dd className="mt-1 font-medium text-slate-200">{order.customerName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">WhatsApp Number</dt>
              <dd className="mt-1 font-mono text-slate-200 tabular-nums">{order.whatsappNumber}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Order Created</dt>
              <dd className="mt-1 font-mono text-slate-200 tabular-nums">{formatDateTime(order.createdAt)}</dd>
            </div>
          </dl>
        </section>
      )}
    </main>
  );
}
