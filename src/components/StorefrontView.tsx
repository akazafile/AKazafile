import { ArrowRight, Check, KeyRound, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import type { PlanId, PublicPlan } from '../shared/types';
import { formatNaira } from '../shared/validation';

interface StorefrontViewProps {
  plans: PublicPlan[];
  loading: boolean;
  error: string | null;
  onSelectPlan: (planId: PlanId) => void;
  onOpenLookup: () => void;
  onOpenAdmin: () => void;
  onRetry: () => void;
}

const HERO_ARTWORK = '/assets/aistudio/383530BF-27F4-4461-A249-574E325AC62A_eb5bed0b.png';
const COMPANION_ARTWORK = '/assets/aistudio/IMG_6743_20103cda.jpeg';

const STEPS = [
  {
    step: '01',
    title: 'Select a Plan',
    detail: 'Choose Daily (24 hours), Weekly (7 days), or Monthly (30 days) access.',
  },
  {
    step: '02',
    title: 'Enter Delivery Details',
    detail: 'Provide your name, email address, and WhatsApp number for receipt delivery.',
  },
  {
    step: '03',
    title: 'Pay via Bank Transfer',
    detail: 'Complete the generated Paystack Bank Transfer reference securely from any Nigerian bank.',
  },
  {
    step: '04',
    title: 'Receive Your Unique Key',
    detail: 'Once Paystack confirms the transfer via webhook, one unique key is emailed and unlocked immediately.',
  },
];

export function StorefrontView({
  plans,
  loading,
  error,
  onSelectPlan,
  onOpenLookup,
  onOpenAdmin,
  onRetry,
}: StorefrontViewProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [companionImgFailed, setCompanionImgFailed] = useState(false);

  const scrollToPlans = () => {
    document.getElementById('plans')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <main>
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-800/70">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-32 right-0 h-[420px] w-[420px] rounded-full bg-[#F59E0B]/8 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 left-0 h-[360px] w-[360px] rounded-full bg-[#38BDF8]/8 blur-3xl"
        />

        <div className="relative mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
          <div className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12 lg:gap-12">
            {/* Left Copy */}
            <div className="flex flex-col justify-center lg:col-span-7">
              <p className="mb-4 text-sm font-medium text-[#38BDF8]">
                Automated Key Delivery · Paystack Bank Transfer · Nigeria (NGN)
              </p>
              <h1 className="font-display text-[clamp(2.35rem,4.4vw,3.75rem)] font-bold leading-[1.06] tracking-tight text-[#F8FAFC]">
                Instant AK File license keys, verified before delivery.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
                Pick your access window, transfer directly through Paystack Bank Transfer, and unlock one unique license key the moment your payment is confirmed by webhook.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={scrollToPlans}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-[#F59E0B] px-6 py-3 text-sm font-semibold text-[#070B12] hover:bg-[#FBBF24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Choose a Plan
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onOpenLookup}
                  className="inline-flex min-h-[48px] items-center justify-center rounded-lg border border-slate-700 bg-[#0C121D] px-5 py-3 text-sm font-semibold text-[#F8FAFC] hover:bg-[#111A29] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Retrieve Purchased Key
                </button>
              </div>
            </div>

            {/* Right Artwork */}
            <div className="flex lg:col-span-5">
              <div className="relative w-full overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0C121D]">
                {!heroImgFailed ? (
                  <img
                    src={HERO_ARTWORK}
                    alt="AK File official emblem featuring tactical operator artwork"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="h-full min-h-[300px] w-full object-cover lg:min-h-[420px]"
                  />
                ) : (
                  <div className="flex h-full min-h-[320px] flex-col items-center justify-center bg-gradient-to-br from-[#0EA5E9]/20 via-[#0C121D] to-[#F59E0B]/20 p-8 text-center">
                    <KeyRound className="h-14 w-14 text-[#F59E0B]" aria-hidden="true" />
                    <p className="mt-4 font-display text-3xl font-bold text-[#F8FAFC]">AK File</p>
                    <p className="mt-1 text-sm text-slate-300">Official Digital License Store</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Full-width 3-column key facts strip */}
          <div className="mt-12 grid grid-cols-1 gap-6 border-t border-slate-800/80 pt-8 sm:grid-cols-3">
            <div>
              <p className="font-mono text-2xl font-semibold text-[#F8FAFC] tabular-nums">1 Key / Order</p>
              <p className="mt-1 text-sm text-slate-400">Atomic key locking prevents duplicate delivery or double sales.</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-[#38BDF8] tabular-nums">Webhook Verified</p>
              <p className="mt-1 text-sm text-slate-400">Keys unlock only after Paystack cryptographic confirmation.</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-[#F59E0B] tabular-nums">₦5,000 – ₦50,000</p>
              <p className="mt-1 text-sm text-slate-400">Flexible 24-hour, 7-day, and 30-day license durations.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Pricing Plans Section */}
      <section id="plans" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="font-display text-3xl font-bold tracking-tight text-[#F8FAFC] sm:text-4xl">
              Subscription Plans
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-slate-400 sm:text-base">
              Select a package to go directly to checkout. Every plan includes one unique private key delivered automatically after Paystack confirmation.
            </p>
          </div>
          <p className="text-xs text-slate-400 whitespace-nowrap shrink-0">
            Currency: Nigerian Naira (NGN)
          </p>
        </div>

        {error && (
          <div className="mt-8 flex flex-col items-start justify-between gap-4 rounded-xl border border-red-500/40 bg-red-950/30 p-5 sm:flex-row sm:items-center">
            <p className="text-sm text-red-200">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="rounded-lg bg-red-500/20 px-4 py-2 text-sm font-medium text-red-100 hover:bg-red-500/30 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {loading && !error ? (
          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-[390px] animate-pulse rounded-2xl border border-slate-800/80 bg-[#0C121D] p-7"
              />
            ))}
          </div>
        ) : (
          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
            {plans.map((plan) => {
              const outOfStock = plan.availableKeys === 0;
              const isHighlighted = Boolean(plan.highlighted);
              return (
                <article
                  key={plan.id}
                  data-testid={`plan-card-${plan.id}`}
                  className={`flex flex-col rounded-2xl border p-7 transition-transform duration-150 hover:-translate-y-0.5 ${
                    isHighlighted
                      ? 'border-[#F59E0B]/60 bg-[#101827]'
                      : 'border-slate-800/90 bg-[#0C121D]'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-display text-xl font-bold text-[#F8FAFC]">{plan.name}</h3>
                    {isHighlighted && (
                      <span className="text-xs font-semibold text-[#F59E0B] whitespace-nowrap shrink-0">
                        Most Popular
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-sm text-slate-400">
                    Valid for {plan.durationLabel} ·{' '}
                    <span className={outOfStock ? 'text-red-400 font-medium' : 'text-[#38BDF8] font-medium'}>
                      {outOfStock ? 'Out of stock' : `${plan.availableKeys} available`}
                    </span>
                  </p>

                  <div className="mt-6 border-y border-slate-800/80 py-5">
                    <p className="font-mono text-4xl font-semibold tracking-tight text-[#F8FAFC] tabular-nums">
                      {formatNaira(plan.priceNaira)}
                    </p>
                    <p className="mt-2 text-sm text-slate-400">{plan.description}</p>
                  </div>

                  <ul className="mt-6 flex-1 space-y-3 text-sm text-slate-300">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-2.5">
                        <Check
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            isHighlighted ? 'text-[#F59E0B]' : 'text-[#38BDF8]'
                          }`}
                          aria-hidden="true"
                        />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>

                  <button
                    type="button"
                    disabled={outOfStock}
                    onClick={() => onSelectPlan(plan.id)}
                    className={`mt-8 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg px-5 py-3 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                      isHighlighted
                        ? 'bg-[#F59E0B] text-[#070B12] hover:bg-[#FBBF24]'
                        : 'bg-[#172338] text-[#F8FAFC] hover:bg-[#1E2E48] border border-slate-700/80'
                    }`}
                  >
                    {outOfStock ? 'Temporarily Out of Stock' : `Buy Now — ${formatNaira(plan.priceNaira)}`}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Automated Process & Companion Emblem */}
      <section id="how-it-works" className="border-t border-slate-800/70 bg-[#0A0F18]">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <h2 className="font-display text-3xl font-bold tracking-tight text-[#F8FAFC] sm:text-4xl">
                Automated purchasing from transfer to key delivery
              </h2>
              <p className="mt-3 text-sm text-slate-400 sm:text-base">
                No manual screenshot checks. No waiting in chats. Every transaction uses a unique reference and server-side Paystack verification.
              </p>

              <ol className="mt-8 space-y-6">
                {STEPS.map((item) => (
                  <li key={item.step} className="flex gap-4 border-b border-slate-800/60 pb-5 last:border-b-0 last:pb-0">
                    <span className="font-mono text-sm font-semibold text-[#F59E0B] tabular-nums">
                      {item.step}
                    </span>
                    <div>
                      <h3 className="font-display text-lg font-semibold text-[#F8FAFC]">
                        {item.title}
                      </h3>
                      <p className="mt-1 text-sm leading-relaxed text-slate-400">{item.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-2xl border border-slate-800/80 bg-[#0C121D]">
                {!companionImgFailed ? (
                  <img
                    src={COMPANION_ARTWORK}
                    alt="AK File partner tactical edition emblem"
                    referrerPolicy="no-referrer"
                    onError={() => setCompanionImgFailed(true)}
                    className="aspect-square w-full object-cover"
                  />
                ) : (
                  <div className="flex aspect-square flex-col items-center justify-center bg-[#111A29] p-8 text-center">
                    <ShieldCheck className="h-12 w-12 text-[#38BDF8]" aria-hidden="true" />
                    <p className="mt-3 font-display text-xl font-bold text-[#F8FAFC]">Protected Delivery</p>
                  </div>
                )}
                <div className="border-t border-slate-800/80 p-5">
                  <p className="font-display text-base font-semibold text-[#F8FAFC]">
                    Strict Anti-Fraud Protection
                  </p>
                  <p className="mt-1 text-sm text-slate-400">
                    License keys are never released on unverified notifications or transfer screenshots. Only official Paystack webhook confirmation unlocks inventory.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Clean Footer */}
      <footer className="border-t border-slate-800/80 bg-[#070B12]">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div>
            <p className="font-display text-lg font-bold text-[#F8FAFC]">AK File</p>
            <p className="mt-1 text-xs text-slate-500">
              © {new Date().getFullYear()} AK File · Automated Digital License Keys
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-sm text-slate-400">
            <button
              type="button"
              onClick={scrollToPlans}
              className="hover:text-[#F8FAFC] transition-colors cursor-pointer"
            >
              Pricing Plans
            </button>
            <button
              type="button"
              onClick={onOpenLookup}
              className="hover:text-[#F8FAFC] transition-colors cursor-pointer"
            >
              Order Lookup
            </button>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="hover:text-[#F8FAFC] transition-colors cursor-pointer"
            >
              Admin Console
            </button>
          </div>
        </div>
      </footer>
    </main>
  );
}
