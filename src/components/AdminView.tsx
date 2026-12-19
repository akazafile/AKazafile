import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Package,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  addSingleLicenseKey,
  deleteAvailableKey,
  fetchAdminAuthStatus,
  fetchAdminOverview,
  loginAdmin,
  manualDeliverOrderKey,
  setupAdminPassword,
  updatePlanPricing,
  uploadBulkLicenseKeys,
  type AdminAuthStatus,
  type AdminOverviewResponse,
} from '../lib/api';
import type { PlanId } from '../shared/types';
import { formatDateTime, formatNaira } from '../shared/validation';

type AdminTab = 'overview' | 'orders' | 'keys' | 'pricing';

interface AdminViewProps {
  adminToken: string | null;
  onTokenChange: (token: string | null) => void;
  onPlansChanged: () => void;
}

export function AdminView({ adminToken, onTokenChange, onPlansChanged }: AdminViewProps) {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters
  const [orderPlanFilter, setOrderPlanFilter] = useState<'all' | PlanId>('all');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [keyPlanFilter, setKeyPlanFilter] = useState<'all' | PlanId>('all');
  const [keyStatusFilter, setKeyStatusFilter] = useState<'all' | 'available' | 'sold'>('all');

  // Add keys state
  const [singlePlanId, setSinglePlanId] = useState<PlanId>('daily');
  const [singleKeyCode, setSingleKeyCode] = useState('');
  const [bulkPlanId, setBulkPlanId] = useState<PlanId>('weekly');
  const [bulkRawKeys, setBulkRawKeys] = useState('');
  const [savingKeys, setSavingKeys] = useState(false);

  // Pricing edits
  const [priceDrafts, setPriceDrafts] = useState<Record<PlanId, string>>({
    daily: '5000',
    weekly: '20000',
    monthly: '50000',
  });
  const [savingPlanId, setSavingPlanId] = useState<PlanId | null>(null);
  const [deliveringOrderId, setDeliveringOrderId] = useState<string | null>(null);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  const loadAuthStatus = useCallback(async () => {
    setAuthLoading(true);
    try {
      const status = await fetchAdminAuthStatus();
      setAuthStatus(status);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to check admin status.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const loadOverview = useCallback(
    async (token: string) => {
      setLoadingData(true);
      try {
        const res = await fetchAdminOverview(token);
        setData(res);
        setPriceDrafts({
          daily: String(res.plans.find((p) => p.id === 'daily')?.priceNaira ?? 5000),
          weekly: String(res.plans.find((p) => p.id === 'weekly')?.priceNaira ?? 20000),
          monthly: String(res.plans.find((p) => p.id === 'monthly')?.priceNaira ?? 50000),
        });
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status === 401) {
          onTokenChange(null);
          setData(null);
          setAuthError('Your admin session expired. Please sign in again.');
        } else {
          setActionMessage({
            type: 'error',
            text: err instanceof Error ? err.message : 'Failed to load admin overview.',
          });
        }
      } finally {
        setLoadingData(false);
      }
    },
    [onTokenChange]
  );

  useEffect(() => {
    void loadAuthStatus();
  }, [loadAuthStatus]);

  useEffect(() => {
    if (adminToken) {
      void loadOverview(adminToken);
    }
  }, [adminToken, loadOverview]);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!authStatus) return;

    if (authStatus.requiresSetup) {
      if (passwordInput.length < 8) {
        setAuthError('Choose a password with at least 8 characters.');
        return;
      }
      if (passwordInput !== confirmPasswordInput) {
        setAuthError('Passwords do not match.');
        return;
      }
      setAuthSubmitting(true);
      try {
        const res = await setupAdminPassword(passwordInput);
        setPasswordInput('');
        setConfirmPasswordInput('');
        setAuthStatus({ configuredByEnv: false, claimed: true, requiresSetup: false });
        onTokenChange(res.token);
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Setup failed.');
      } finally {
        setAuthSubmitting(false);
      }
    } else {
      setAuthSubmitting(true);
      try {
        const res = await loginAdmin(passwordInput);
        setPasswordInput('');
        onTokenChange(res.token);
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Invalid password.');
      } finally {
        setAuthSubmitting(false);
      }
    }
  };

  const handleAddSingleKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setActionMessage(null);
    if (!singleKeyCode.trim()) {
      setActionMessage({ type: 'error', text: 'Enter a license key code to add.' });
      return;
    }
    setSavingKeys(true);
    try {
      await addSingleLicenseKey(adminToken, singlePlanId, singleKeyCode.trim());
      setSingleKeyCode('');
      setActionMessage({ type: 'success', text: `Added 1 new ${singlePlanId} license key to inventory.` });
      await loadOverview(adminToken);
      onPlansChanged();
    } catch (err) {
      setActionMessage({ type: 'error', text: err instanceof Error ? err.message : 'Unable to add key.' });
    } finally {
      setSavingKeys(false);
    }
  };

  const handleBulkUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setActionMessage(null);
    if (!bulkRawKeys.trim()) {
      setActionMessage({ type: 'error', text: 'Paste one or more license keys (one per line or comma-separated).' });
      return;
    }
    setSavingKeys(true);
    try {
      const res = await uploadBulkLicenseKeys(adminToken, bulkPlanId, bulkRawKeys);
      setBulkRawKeys('');
      setActionMessage({
        type: 'success',
        text: `Uploaded ${res.addedCount} unique ${bulkPlanId} key${res.addedCount === 1 ? '' : 's'}${
          res.skippedDuplicates > 0 ? ` (${res.skippedDuplicates} duplicate${res.skippedDuplicates === 1 ? '' : 's'} skipped)` : ''
        }.`,
      });
      await loadOverview(adminToken);
      onPlansChanged();
    } catch (err) {
      setActionMessage({ type: 'error', text: err instanceof Error ? err.message : 'Bulk upload failed.' });
    } finally {
      setSavingKeys(false);
    }
  };

  const handleDeleteKey = async (keyId: string) => {
    if (!adminToken) return;
    setActionMessage(null);
    try {
      await deleteAvailableKey(adminToken, keyId);
      setActionMessage({ type: 'success', text: 'Removed available license key.' });
      await loadOverview(adminToken);
      onPlansChanged();
    } catch (err) {
      setActionMessage({ type: 'error', text: err instanceof Error ? err.message : 'Unable to delete key.' });
    }
  };

  const handleManualDeliver = async (orderId: string, reference: string) => {
    if (!adminToken) return;
    setActionMessage(null);
    setDeliveringOrderId(orderId);
    try {
      const res = await manualDeliverOrderKey(adminToken, orderId, 'Manual verified delivery from Admin Console.');
      setActionMessage({
        type: 'success',
        text: `Order ${reference} fulfilled manually with unique key ${res.assignedKeyCode}.`,
      });
      await loadOverview(adminToken);
      onPlansChanged();
    } catch (err) {
      setActionMessage({ type: 'error', text: err instanceof Error ? err.message : 'Manual delivery failed.' });
    } finally {
      setDeliveringOrderId(null);
    }
  };

  const handleSavePrice = async (planId: PlanId) => {
    if (!adminToken) return;
    setActionMessage(null);
    const parsed = Number(priceDrafts[planId]);
    if (!Number.isFinite(parsed) || parsed < 100) {
      setActionMessage({ type: 'error', text: 'Enter a valid Naira price of at least ₦100.' });
      return;
    }
    setSavingPlanId(planId);
    try {
      const res = await updatePlanPricing(adminToken, planId, parsed);
      setActionMessage({
        type: 'success',
        text: `Updated ${res.plan.name} price to ${formatNaira(res.plan.priceNaira)}.`,
      });
      await loadOverview(adminToken);
      onPlansChanged();
    } catch (err) {
      setActionMessage({ type: 'error', text: err instanceof Error ? err.message : 'Unable to update price.' });
    } finally {
      setSavingPlanId(null);
    }
  };

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKeyId(id);
      setTimeout(() => setCopiedKeyId(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  // Unauthenticated Gate
  if (!adminToken) {
    return (
      <main className="mx-auto max-w-md px-4 py-16 sm:px-6">
        <div className="rounded-2xl border border-slate-800/90 bg-[#0C121D] p-7 sm:p-8">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>

          {authLoading ? (
            <p className="mt-5 text-sm text-slate-400">Checking admin security status…</p>
          ) : (
            <>
              <h1 className="mt-5 font-display text-2xl font-bold text-[#F8FAFC]">
                {authStatus?.requiresSetup ? 'Claim Admin Password' : 'Admin Dashboard Sign In'}
              </h1>
              <p className="mt-2 text-sm text-slate-400">
                {authStatus?.requiresSetup
                  ? 'Set your private administrator password to lock inventory, order controls, and pricing management. You can also override it later with the ADMIN_PASSCODE secret.'
                  : 'Enter your administrator password to manage license keys, orders, and subscription pricing.'}
              </p>

              <form onSubmit={handleAuthSubmit} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="admin-password" className="block text-sm font-medium text-slate-200">
                    {authStatus?.requiresSetup ? 'New Admin Password' : 'Admin Password'}
                  </label>
                  <input
                    id="admin-password"
                    type="password"
                    autoComplete={authStatus?.requiresSetup ? 'new-password' : 'current-password'}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder={authStatus?.requiresSetup ? 'Minimum 8 characters' : 'Enter password'}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-4 py-3 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#38BDF8]"
                  />
                </div>

                {authStatus?.requiresSetup && (
                  <div>
                    <label htmlFor="admin-password-confirm" className="block text-sm font-medium text-slate-200">
                      Confirm Password
                    </label>
                    <input
                      id="admin-password-confirm"
                      type="password"
                      autoComplete="new-password"
                      value={confirmPasswordInput}
                      onChange={(e) => setConfirmPasswordInput(e.target.value)}
                      placeholder="Re-enter password"
                      className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-4 py-3 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#38BDF8]"
                    />
                  </div>
                )}

                {authError && (
                  <p className="rounded-lg border border-red-500/40 bg-red-950/30 p-3 text-xs text-red-200">
                    {authError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="inline-flex min-h-[46px] w-full items-center justify-center rounded-lg bg-[#F59E0B] px-5 py-2.5 text-sm font-semibold text-[#070B12] hover:bg-[#FBBF24] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {authSubmitting
                    ? 'Verifying…'
                    : authStatus?.requiresSetup
                      ? 'Set Password & Open Dashboard'
                      : 'Sign In'}
                </button>
              </form>
            </>
          )}
        </div>
      </main>
    );
  }

  const filteredOrders = (data?.orders ?? []).filter((o) => {
    if (orderPlanFilter !== 'all' && o.planId !== orderPlanFilter) return false;
    if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;
    if (orderSearch.trim()) {
      const q = orderSearch.trim().toLowerCase();
      return (
        o.reference.toLowerCase().includes(q) ||
        o.customerEmail.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.whatsappNumber.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const filteredKeys = (data?.licenseKeys ?? []).filter((k) => {
    if (keyPlanFilter !== 'all' && k.planId !== keyPlanFilter) return false;
    if (keyStatusFilter !== 'all' && k.status !== keyStatusFilter) return false;
    return true;
  });

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'orders', label: 'Orders', icon: ShoppingBag },
    { id: 'keys', label: 'License Keys', icon: KeyRound },
    { id: 'pricing', label: 'Pricing & Webhook', icon: Settings },
  ];

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/webhooks/paystack`
      : '/api/webhooks/paystack';

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header Row */}
      <div className="flex flex-col gap-4 border-b border-slate-800/80 pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#F8FAFC]">
            Admin Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Manage AK File license inventory, verify orders, deliver keys, and update plan prices.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={loadingData}
            onClick={() => void loadOverview(adminToken)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0C121D] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-[#111A29] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              onTokenChange(null);
              setData(null);
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0C121D] px-3.5 py-2 text-xs font-semibold text-slate-300 hover:text-red-300 hover:border-red-500/40 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div role="tablist" aria-label="Admin sections" className="mt-6 flex gap-1.5 overflow-x-auto pb-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#172338] text-[#F59E0B] border border-[#F59E0B]/40'
                  : 'text-slate-400 hover:text-[#F8FAFC] hover:bg-[#0C121D] border border-transparent'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

      {actionMessage && (
        <div
          className={`mt-5 flex items-start gap-2.5 rounded-xl border p-4 text-sm ${
            actionMessage.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-100'
              : 'border-red-500/40 bg-red-950/30 text-red-200'
          }`}
        >
          {actionMessage.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
          )}
          <span>{actionMessage.text}</span>
        </div>
      )}

      {!data && loadingData && (
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border border-slate-800 bg-[#0C121D]" />
          ))}
        </div>
      )}

      {/* OVERVIEW TAB */}
      {data && tab === 'overview' && (
        <div className="mt-6 space-y-8">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-800/90 bg-[#0C121D] p-5">
              <p className="text-xs font-medium text-slate-400">Total Revenue (Paid)</p>
              <p className="mt-2 font-mono text-3xl font-semibold text-[#F59E0B] tabular-nums">
                {formatNaira(data.summary.totalRevenueNaira)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {data.summary.paidOrdersCount} confirmed orders
              </p>
            </div>
            <div className="rounded-xl border border-slate-800/90 bg-[#0C121D] p-5">
              <p className="text-xs font-medium text-slate-400">Pending Payments</p>
              <p className="mt-2 font-mono text-3xl font-semibold text-[#F8FAFC] tabular-nums">
                {data.summary.pendingOrdersCount}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {data.summary.awaitingStockCount} awaiting stock
              </p>
            </div>
            <div className="rounded-xl border border-slate-800/90 bg-[#0C121D] p-5">
              <p className="text-xs font-medium text-slate-400">Available License Keys</p>
              <p className="mt-2 font-mono text-3xl font-semibold text-[#38BDF8] tabular-nums">
                {data.summary.availableKeysTotal}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                D: {data.summary.availableKeysByPlan.daily} · W: {data.summary.availableKeysByPlan.weekly} · M:{' '}
                {data.summary.availableKeysByPlan.monthly}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800/90 bg-[#0C121D] p-5">
              <p className="text-xs font-medium text-slate-400">Sold Keys Delivered</p>
              <p className="mt-2 font-mono text-3xl font-semibold text-[#F8FAFC] tabular-nums">
                {data.summary.soldKeysTotal}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                1 unique key per verified order
              </p>
            </div>
          </div>

          {/* Breakdown by Plan */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-800/90 bg-[#0C121D] p-6 lg:col-span-7">
              <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
                Daily, Weekly & Monthly Performance
              </h2>
              <div className="mt-5 space-y-5">
                {(['daily', 'weekly', 'monthly'] as PlanId[]).map((planId) => {
                  const plan = data.plans.find((p) => p.id === planId);
                  const rev =
                    planId === 'daily'
                      ? data.summary.dailyRevenueNaira
                      : planId === 'weekly'
                        ? data.summary.weeklyRevenueNaira
                        : data.summary.monthlyRevenueNaira;
                  const share =
                    data.summary.totalRevenueNaira > 0
                      ? Math.round((rev / data.summary.totalRevenueNaira) * 100)
                      : 0;
                  return (
                    <div key={planId}>
                      <div className="flex items-baseline justify-between text-sm">
                        <span className="font-medium text-slate-200">
                          {plan?.name ?? planId}{' '}
                          <span className="text-xs text-slate-500">
                            · {data.summary.ordersByPlan[planId]}{' '}
                            {data.summary.ordersByPlan[planId] === 1 ? 'order' : 'orders'} ·{' '}
                            {data.summary.availableKeysByPlan[planId]} left
                          </span>
                        </span>
                        <span className="font-mono font-semibold text-[#F8FAFC] tabular-nums">
                          {formatNaira(rev)}
                        </span>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800/90">
                        <div
                          className={`h-full rounded-full ${
                            planId === 'weekly' ? 'bg-[#F59E0B]' : planId === 'monthly' ? 'bg-[#38BDF8]' : 'bg-emerald-400'
                          }`}
                          style={{ width: `${share}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800/90 bg-[#0C121D] p-6 lg:col-span-5">
              <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
                Recent Webhook Events
              </h2>
              {data.webhookEvents.length === 0 ? (
                <p className="mt-4 text-sm text-slate-400">No webhook deliveries recorded yet.</p>
              ) : (
                <ul className="mt-4 divide-y divide-slate-800/80">
                  {data.webhookEvents.slice(0, 5).map((evt) => (
                    <li key={evt.id} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-[#38BDF8]">{evt.reference}</span>
                        <span className="text-slate-500 tabular-nums">{formatDateTime(evt.receivedAt)}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-300">{evt.summary}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ORDERS TAB */}
      {data && tab === 'orders' && (
        <div className="mt-6 space-y-5">
          <div className="flex flex-col gap-3 rounded-xl border border-slate-800/90 bg-[#0C121D] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
              <input
                type="text"
                placeholder="Search reference, email, or name…"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#070B12] py-2 pl-9 pr-3 text-sm text-[#F8FAFC] placeholder:text-slate-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter orders by plan"
                value={orderPlanFilter}
                onChange={(e) => setOrderPlanFilter(e.target.value as 'all' | PlanId)}
                className="rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs font-medium text-slate-200"
              >
                <option value="all">All Plans</option>
                <option value="daily">Daily Plan</option>
                <option value="weekly">Weekly Plan</option>
                <option value="monthly">Monthly Plan</option>
              </select>
              <select
                aria-label="Filter orders by status"
                value={orderStatusFilter}
                onChange={(e) => setOrderStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs font-medium text-slate-200"
              >
                <option value="all">All Statuses</option>
                <option value="paid">Paid & Delivered</option>
                <option value="pending">Pending</option>
                <option value="awaiting_stock">Awaiting Stock</option>
                <option value="amount_mismatch">Amount Mismatch</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-800/90 bg-[#0C121D]">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-slate-800 bg-[#101827] text-xs font-medium text-slate-400">
                <tr>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">License Key / Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-400">
                      No orders match your current filters.
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((order) => {
                    const isPaid = order.status === 'paid';
                    return (
                      <tr key={order.id} className="hover:bg-[#111A29]/60 transition-colors">
                        <td className="px-4 py-3.5 align-top">
                          <p className="font-mono text-xs font-medium text-[#F8FAFC] tabular-nums">{order.reference}</p>
                          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">{formatDateTime(order.createdAt)}</p>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <p className="font-medium text-slate-200">{order.customerName}</p>
                          <p className="text-xs text-slate-400">{order.customerEmail}</p>
                          <p className="font-mono text-xs text-slate-500">{order.whatsappNumber}</p>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <p className="text-slate-200">{order.planName}</p>
                          <p className="text-xs text-slate-500">{order.durationLabel}</p>
                        </td>
                        <td className="px-4 py-3.5 text-right align-top font-mono font-medium text-[#F8FAFC] tabular-nums">
                          {formatNaira(order.amountNaira)}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                              isPaid
                                ? 'text-emerald-400'
                                : order.status === 'amount_mismatch'
                                  ? 'text-red-400'
                                  : 'text-[#F59E0B]'
                            }`}
                          >
                            {isPaid ? (
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {order.status === 'paid'
                              ? 'Paid'
                              : order.status === 'pending'
                                ? 'Pending'
                                : order.status === 'awaiting_stock'
                                  ? 'Awaiting Stock'
                                  : 'Mismatch'}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          {isPaid && order.assignedKeyCode ? (
                            <div>
                              <code className="font-mono text-xs text-[#38BDF8] tabular-nums">{order.assignedKeyCode}</code>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {order.deliveryMethod === 'manual_admin' ? 'Manual delivery' : 'Paystack verified'}
                              </p>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={deliveringOrderId === order.id}
                              onClick={() => void handleManualDeliver(order.id, order.reference)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F59E0B] px-3 py-1.5 text-xs font-semibold text-[#070B12] hover:bg-[#FBBF24] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                            >
                              <Send className="h-3 w-3" aria-hidden="true" />
                              {deliveringOrderId === order.id ? 'Delivering…' : 'Manual Deliver'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* LICENSE KEYS TAB */}
      {data && tab === 'keys' && (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Single Key Add */}
            <form
              onSubmit={handleAddSingleKey}
              className="rounded-2xl border border-slate-800/90 bg-[#0C121D] p-6"
            >
              <div className="flex items-center gap-2">
                <Plus className="h-4 w-4 text-[#F59E0B]" aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">Add Single License Key</h2>
              </div>
              <div className="mt-4 space-y-4">
                <div>
                  <label htmlFor="single-plan" className="block text-xs font-medium text-slate-300">
                    Plan Package
                  </label>
                  <select
                    id="single-plan"
                    value={singlePlanId}
                    onChange={(e) => setSinglePlanId(e.target.value as PlanId)}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3.5 py-2.5 text-sm text-[#F8FAFC]"
                  >
                    <option value="daily">Daily Plan (24 hours)</option>
                    <option value="weekly">Weekly Plan (7 days)</option>
                    <option value="monthly">Monthly Plan (30 days)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="single-key-code" className="block text-xs font-medium text-slate-300">
                    License Key Code
                  </label>
                  <input
                    id="single-key-code"
                    type="text"
                    placeholder="e.g. AKF-DAY-9A2B-7C4D"
                    value={singleKeyCode}
                    onChange={(e) => setSingleKeyCode(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3.5 py-2.5 font-mono text-sm text-[#F8FAFC] placeholder:text-slate-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingKeys}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#F59E0B] px-5 py-2 text-sm font-semibold text-[#070B12] hover:bg-[#FBBF24] cursor-pointer disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add Key
                </button>
              </div>
            </form>

            {/* Bulk Key Upload */}
            <form
              onSubmit={handleBulkUpload}
              className="rounded-2xl border border-slate-800/90 bg-[#0C121D] p-6"
            >
              <div className="flex items-center gap-2">
                <Upload className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">Bulk Upload Multiple Keys</h2>
              </div>
              <div className="mt-4 space-y-4">
                <div>
                  <label htmlFor="bulk-plan" className="block text-xs font-medium text-slate-300">
                    Target Plan
                  </label>
                  <select
                    id="bulk-plan"
                    value={bulkPlanId}
                    onChange={(e) => setBulkPlanId(e.target.value as PlanId)}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3.5 py-2.5 text-sm text-[#F8FAFC]"
                  >
                    <option value="daily">Daily Plan (24 hours)</option>
                    <option value="weekly">Weekly Plan (7 days)</option>
                    <option value="monthly">Monthly Plan (30 days)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="bulk-keys-textarea" className="block text-xs font-medium text-slate-300">
                    Paste Keys (one per line or comma-separated)
                  </label>
                  <textarea
                    id="bulk-keys-textarea"
                    rows={3}
                    placeholder={'AKF-WK7-1111-AAAA\nAKF-WK7-2222-BBBB\nAKF-WK7-3333-CCCC'}
                    value={bulkRawKeys}
                    onChange={(e) => setBulkRawKeys(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3.5 py-2.5 font-mono text-xs text-[#F8FAFC] placeholder:text-slate-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingKeys}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#172338] px-5 py-2 text-sm font-semibold text-[#F8FAFC] border border-[#38BDF8]/50 hover:bg-[#1E2E48] cursor-pointer disabled:opacity-50"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Upload Unique Keys
                </button>
              </div>
            </form>
          </div>

          {/* Inventory List */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
                License Inventory ({filteredKeys.length})
              </h2>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Filter keys by plan"
                  value={keyPlanFilter}
                  onChange={(e) => setKeyPlanFilter(e.target.value as 'all' | PlanId)}
                  className="rounded-lg border border-slate-700 bg-[#0C121D] px-3 py-1.5 text-xs text-slate-200"
                >
                  <option value="all">All Plans</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
                <select
                  aria-label="Filter keys by status"
                  value={keyStatusFilter}
                  onChange={(e) => setKeyStatusFilter(e.target.value as 'all' | 'available' | 'sold')}
                  className="rounded-lg border border-slate-700 bg-[#0C121D] px-3 py-1.5 text-xs text-slate-200"
                >
                  <option value="all">Available & Sold</option>
                  <option value="available">Available Only</option>
                  <option value="sold">Sold Only</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-800/90 bg-[#0C121D]">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-slate-800 bg-[#101827] text-xs font-medium text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Key Code</th>
                    <th className="px-4 py-3">Plan</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Assigned Order</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredKeys.map((key) => (
                    <tr key={key.id} className="hover:bg-[#111A29]/60">
                      <td className="px-4 py-3 font-mono text-xs text-[#F8FAFC] tabular-nums">{key.code}</td>
                      <td className="px-4 py-3 capitalize text-slate-300">{key.planId}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`text-xs font-medium ${
                            key.status === 'available' ? 'text-[#38BDF8]' : 'text-slate-400'
                          }`}
                        >
                          {key.status === 'available' ? 'Available' : 'Sold'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-400">
                        {key.assignedReference ? (
                          <span>
                            <span className="font-mono text-slate-300">{key.assignedReference}</span> · {key.assignedEmail}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`Copy key ${key.code}`}
                            onClick={() => void handleCopy(key.code, key.id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 bg-[#070B12] text-slate-300 hover:text-[#F8FAFC] cursor-pointer"
                          >
                            {copiedKeyId === key.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                          {key.status === 'available' && (
                            <button
                              type="button"
                              aria-label={`Delete key ${key.code}`}
                              onClick={() => void handleDeleteKey(key.id)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 bg-[#070B12] text-slate-400 hover:border-red-500/40 hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PRICING & WEBHOOK TAB */}
      {data && tab === 'pricing' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-2xl border border-slate-800/90 bg-[#0C121D] p-6 lg:col-span-7">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-[#F59E0B]" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
                Manage Subscription Prices
              </h2>
            </div>
            <p className="mt-1 text-sm text-slate-400">
              Updates take effect immediately on the storefront and for all new Paystack checkout references.
            </p>

            <div className="mt-5 divide-y divide-slate-800/80">
              {data.plans.map((plan) => (
                <div key={plan.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#F8FAFC]">{plan.name}</h3>
                    <p className="text-xs text-slate-400">Valid for {plan.durationLabel}</p>
                  </div>
                  <div className="flex items-end gap-2">
                    <div>
                      <label htmlFor={`price-${plan.id}`} className="block text-xs text-slate-400">
                        Price (NGN)
                      </label>
                      <input
                        id={`price-${plan.id}`}
                        type="number"
                        min={100}
                        step={500}
                        value={priceDrafts[plan.id]}
                        onChange={(e) =>
                          setPriceDrafts((prev) => ({ ...prev, [plan.id]: e.target.value }))
                        }
                        className="mt-1 w-36 rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 font-mono text-sm text-[#F8FAFC] tabular-nums"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={savingPlanId === plan.id}
                      onClick={() => void handleSavePrice(plan.id)}
                      className="min-h-[40px] rounded-lg bg-[#F59E0B] px-4 py-2 text-xs font-semibold text-[#070B12] hover:bg-[#FBBF24] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      {savingPlanId === plan.id ? 'Saving…' : 'Save Price'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-[#0C121D] p-6 lg:col-span-5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
                Paystack Webhook & Email Status
              </h2>
            </div>

            <div className="mt-5 space-y-4 text-sm">
              <div>
                <p className="text-xs font-medium text-slate-400">Official Webhook Endpoint URL</p>
                <div className="mt-1.5 flex items-center gap-2">
                  <code className="flex-1 truncate rounded-lg border border-slate-800 bg-[#070B12] px-3 py-2 font-mono text-xs text-[#38BDF8]">
                    {webhookUrl}
                  </code>
                  <button
                    type="button"
                    aria-label="Copy webhook URL"
                    onClick={() => void handleCopy(webhookUrl, 'webhook')}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-[#070B12] text-slate-300 hover:text-[#F8FAFC] cursor-pointer"
                  >
                    {copiedKeyId === 'webhook' ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  Paste this URL into your Paystack Dashboard → Settings → API Keys & Webhooks.
                </p>
              </div>

              <dl className="space-y-2.5 border-t border-slate-800/80 pt-4 text-xs">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-400">Paystack API Secret</dt>
                  <dd className={data.summary.paystackConfigured ? 'font-medium text-emerald-400' : 'font-medium text-[#F59E0B]'}>
                    {data.summary.paystackConfigured ? `Connected (${data.summary.paystackMode})` : 'Not set in Secrets'}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-400">Email Delivery Provider</dt>
                  <dd className={data.summary.emailConfigured ? 'font-medium text-emerald-400' : 'font-medium text-[#F59E0B]'}>
                    {data.summary.emailConfigured ? 'Resend Connected' : 'Not set in Secrets'}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-400">Signature Verification</dt>
                  <dd className="font-mono text-slate-200">HMAC-SHA512</dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
