import { ArrowLeft, Building2, Lock, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { createCheckoutOrder } from '../lib/api';
import type { PlanId, PublicOrderView, PublicPlan } from '../shared/types';
import { formatNaira, validateCheckoutInput } from '../shared/validation';

interface CheckoutViewProps {
  plans: PublicPlan[];
  selectedPlanId: PlanId;
  onChangePlan: (planId: PlanId) => void;
  onBackToStore: () => void;
  onOrderCreated: (order: PublicOrderView, serverMessage: string) => void;
}

export function CheckoutView({
  plans,
  selectedPlanId,
  onChangePlan,
  onBackToStore,
  onOrderCreated,
}: CheckoutViewProps) {
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) ?? plans[0];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!selectedPlan) {
      setSubmitError('Please select a valid subscription plan.');
      return;
    }

    const validation = validateCheckoutInput({
      planId: selectedPlan.id,
      customerName,
      customerEmail,
      whatsappNumber,
      paymentMethod: 'bank_transfer',
    });

    if (!validation.valid || !validation.sanitized) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const response = await createCheckoutOrder(validation.sanitized);
      onOrderCreated(response.order, response.message);
    } catch (err) {
      const typedErr = err as Error & { fieldErrors?: Record<string, string> };
      if (typedErr.fieldErrors) {
        setFieldErrors(typedErr.fieldErrors);
      }
      setSubmitError(typedErr.message || 'Unable to create checkout order. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!selectedPlan) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="text-slate-300">Loading subscription packages…</p>
      </main>
    );
  }

  const outOfStock = selectedPlan.availableKeys === 0;

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <button
        type="button"
        onClick={onBackToStore}
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-400 hover:text-[#F8FAFC] transition-colors cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Plans
      </button>

      <div className="mt-6">
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#F8FAFC]">
          Complete Your Checkout
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          Enter your delivery details below to generate a unique Paystack Bank Transfer reference.
        </p>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Form Column */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-2xl border border-slate-800/90 bg-[#0C121D] p-6 sm:p-8 lg:col-span-7"
        >
          <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
            Customer & Delivery Details
          </h2>

          {/* Plan quick switch */}
          <div className="mt-5">
            <span className="block text-xs font-medium text-slate-400">Selected Package</span>
            <div className="mt-2 grid grid-cols-3 gap-2 rounded-xl bg-[#070B12] p-1.5 border border-slate-800/80">
              {plans.map((plan) => {
                const active = plan.id === selectedPlan.id;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => onChangePlan(plan.id)}
                    className={`rounded-lg px-2 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap truncate cursor-pointer ${
                      active
                        ? 'bg-[#172338] text-[#F59E0B] border border-[#F59E0B]/40'
                        : 'text-slate-400 hover:text-[#F8FAFC] border border-transparent'
                    }`}
                  >
                    {plan.name.replace(' Plan', '')} · {formatNaira(plan.priceNaira)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-6 space-y-5">
            <div>
              <label htmlFor="checkout-name" className="block text-sm font-medium text-slate-200">
                Full Name
              </label>
              <input
                id="checkout-name"
                type="text"
                autoComplete="name"
                placeholder="e.g. Chinedu Okeke"
                value={customerName}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  if (fieldErrors.customerName) {
                    setFieldErrors((prev) => ({ ...prev, customerName: '' }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.customerName)}
                className="mt-1.5 w-full rounded-lg border border-slate-700/90 bg-[#070B12] px-4 py-3 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#38BDF8]"
              />
              {fieldErrors.customerName && (
                <p className="mt-1.5 text-xs text-red-400">{fieldErrors.customerName}</p>
              )}
            </div>

            <div>
              <label htmlFor="checkout-email" className="block text-sm font-medium text-slate-200">
                Email Address
              </label>
              <input
                id="checkout-email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={customerEmail}
                onChange={(e) => {
                  setCustomerEmail(e.target.value);
                  if (fieldErrors.customerEmail) {
                    setFieldErrors((prev) => ({ ...prev, customerEmail: '' }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.customerEmail)}
                className="mt-1.5 w-full rounded-lg border border-slate-700/90 bg-[#070B12] px-4 py-3 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#38BDF8]"
              />
              <p className="mt-1 text-xs text-slate-500">
                Your unique license key will be emailed to this address right after confirmation.
              </p>
              {fieldErrors.customerEmail && (
                <p className="mt-1 text-xs text-red-400">{fieldErrors.customerEmail}</p>
              )}
            </div>

            <div>
              <label htmlFor="checkout-whatsapp" className="block text-sm font-medium text-slate-200">
                WhatsApp Number
              </label>
              <input
                id="checkout-whatsapp"
                type="tel"
                autoComplete="tel"
                placeholder="e.g. +234 803 123 4567"
                value={whatsappNumber}
                onChange={(e) => {
                  setWhatsappNumber(e.target.value);
                  if (fieldErrors.whatsappNumber) {
                    setFieldErrors((prev) => ({ ...prev, whatsappNumber: '' }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.whatsappNumber)}
                className="mt-1.5 w-full rounded-lg border border-slate-700/90 bg-[#070B12] px-4 py-3 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#38BDF8]"
              />
              {fieldErrors.whatsappNumber && (
                <p className="mt-1.5 text-xs text-red-400">{fieldErrors.whatsappNumber}</p>
              )}
            </div>
          </div>

          {/* Payment Method Selection */}
          <div className="mt-7 border-t border-slate-800/80 pt-6">
            <span className="block text-sm font-medium text-slate-200">Payment Gateway & Method</span>
            <label className="mt-3 flex cursor-pointer items-start gap-3.5 rounded-xl border border-[#38BDF8]/60 bg-[#0F1B2C] p-4">
              <input
                type="radio"
                name="paymentMethod"
                value="bank_transfer"
                checked
                readOnly
                className="mt-1 h-4 w-4 accent-[#38BDF8]"
              />
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
                  <span className="text-sm font-semibold text-[#F8FAFC]">
                    Paystack · Bank Transfer
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                  A unique transaction reference will be generated for your order. Transfer from any bank app via Paystack to unlock your key automatically.
                </p>
              </div>
            </label>
          </div>

          {submitError && (
            <div className="mt-5 rounded-lg border border-red-500/40 bg-red-950/30 p-3.5 text-sm text-red-200">
              {submitError}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || outOfStock}
            className="mt-6 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-lg bg-[#F59E0B] px-6 py-3 text-sm font-semibold text-[#070B12] hover:bg-[#FBBF24] transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Lock className="h-4 w-4" aria-hidden="true" />
            {submitting
              ? 'Generating Payment Reference…'
              : outOfStock
                ? 'Selected Plan Out of Stock'
                : `Proceed to Paystack Transfer (${formatNaira(selectedPlan.priceNaira)})`}
          </button>
        </form>

        {/* Order Summary Column */}
        <aside className="flex flex-col gap-5 lg:col-span-5">
          <div className="rounded-2xl border border-slate-800/90 bg-[#101827] p-6">
            <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">Order Summary</h2>
            <dl className="mt-5 space-y-4 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Package</dt>
                <dd className="font-semibold text-[#F8FAFC]">{selectedPlan.name}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Validity</dt>
                <dd className="text-slate-200">{selectedPlan.durationLabel}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Quantity</dt>
                <dd className="font-mono text-slate-200 tabular-nums">1 Unique Key</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Stock Available</dt>
                <dd className={`font-mono tabular-nums ${outOfStock ? 'text-red-400' : 'text-[#38BDF8]'}`}>
                  {selectedPlan.availableKeys}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Payment Method</dt>
                <dd className="text-slate-200">Bank Transfer (Paystack)</dd>
              </div>
              <div className="flex items-center justify-between border-t border-slate-800 pt-4">
                <dt className="text-base font-semibold text-[#F8FAFC]">Total Amount</dt>
                <dd className="font-mono text-2xl font-semibold text-[#F59E0B] tabular-nums">
                  {formatNaira(selectedPlan.priceNaira)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-slate-800/80 bg-[#0C121D] p-6">
            <div className="flex items-center gap-2 text-[#38BDF8]">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold text-[#F8FAFC]">
                Verified Delivery Guarantee
              </h3>
            </div>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-400">
              Every order receives a unique reference code. License keys are assigned exclusively after official Paystack confirmation — never from unverified transfer alerts or screenshots.
            </p>
          </div>
        </aside>
      </div>
    </main>
  );
}
