import { useCallback, useEffect, useState } from 'react';
import { AdminView } from './components/AdminView';
import { CheckoutView } from './components/CheckoutView';
import { Navbar, type AppView } from './components/Navbar';
import { OrderStatusView } from './components/OrderStatusView';
import { StorefrontView } from './components/StorefrontView';
import { fetchPlans } from './lib/api';
import type { PlanId, PublicOrderView, PublicPlan } from './shared/types';
import { isValidPlanId } from './shared/validation';

function parseUrlState(): {
  view: AppView;
  planId: PlanId;
  reference: string;
  email: string;
} {
  const params = new URLSearchParams(window.location.search);
  const rawView = params.get('view');
  const view: AppView =
    rawView === 'checkout' || rawView === 'order' || rawView === 'admin' ? rawView : 'store';
  const rawPlan = params.get('plan');
  const planId: PlanId = isValidPlanId(rawPlan) ? rawPlan : 'weekly';
  const reference = params.get('reference') ?? '';
  const email = params.get('email') ?? '';
  return { view, planId, reference, email };
}

export default function App() {
  const initial = parseUrlState();
  const [view, setView] = useState<AppView>(initial.view);
  const [selectedPlanId, setSelectedPlanId] = useState<PlanId>(initial.planId);
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [plansError, setPlansError] = useState<string | null>(null);

  const [currentOrder, setCurrentOrder] = useState<PublicOrderView | null>(null);
  const [orderNotice, setOrderNotice] = useState<string | null>(null);
  const [lookupRef, setLookupRef] = useState(initial.reference);
  const [lookupEmail, setLookupEmail] = useState(initial.email);

  // Admin auth Bearer token lives strictly in React memory (never localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const loadPlans = useCallback(async () => {
    setLoadingPlans(true);
    setPlansError(null);
    try {
      const res = await fetchPlans();
      setPlans(res.plans);
    } catch (err) {
      setPlansError(err instanceof Error ? err.message : 'Unable to load subscription plans.');
    } finally {
      setLoadingPlans(false);
    }
  }, []);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const syncUrl = (nextView: AppView, extras?: Record<string, string | undefined>) => {
    const url = new URL(window.location.href);
    url.search = '';
    if (nextView !== 'store') {
      url.searchParams.set('view', nextView);
    }
    if (extras) {
      for (const [k, v] of Object.entries(extras)) {
        if (v) url.searchParams.set(k, v);
      }
    }
    window.history.pushState({}, '', url.toString());
  };

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseUrlState();
      setView(parsed.view);
      setSelectedPlanId(parsed.planId);
      setLookupRef(parsed.reference);
      setLookupEmail(parsed.email);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleNavigate = (nextView: AppView, sectionId?: string) => {
    setView(nextView);
    syncUrl(nextView, nextView === 'checkout' ? { plan: selectedPlanId } : undefined);
    if (nextView === 'store' && sectionId) {
      setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSelectPlan = (planId: PlanId) => {
    setSelectedPlanId(planId);
    setView('checkout');
    syncUrl('checkout', { plan: planId });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOrderCreated = (order: PublicOrderView, serverMessage: string) => {
    setCurrentOrder(order);
    setOrderNotice(serverMessage);
    setLookupRef(order.reference);
    setLookupEmail(order.customerEmail);
    setView('order');
    syncUrl('order', { reference: order.reference, email: order.customerEmail });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void loadPlans();
  };

  return (
    <div className="min-h-screen bg-[#070B12] text-[#F8FAFC]">
      <Navbar
        activeView={view}
        onNavigate={handleNavigate}
        onStartBuy={() => handleSelectPlan(selectedPlanId)}
      />

      {view === 'store' && (
        <StorefrontView
          plans={plans}
          loading={loadingPlans}
          error={plansError}
          onSelectPlan={handleSelectPlan}
          onOpenLookup={() => handleNavigate('order')}
          onOpenAdmin={() => handleNavigate('admin')}
          onRetry={() => void loadPlans()}
        />
      )}

      {view === 'checkout' && (
        <CheckoutView
          plans={plans}
          selectedPlanId={selectedPlanId}
          onChangePlan={(planId) => {
            setSelectedPlanId(planId);
            syncUrl('checkout', { plan: planId });
          }}
          onBackToStore={() => handleNavigate('store', 'plans')}
          onOrderCreated={handleOrderCreated}
        />
      )}

      {view === 'order' && (
        <OrderStatusView
          initialOrder={currentOrder}
          initialMessage={orderNotice}
          initialReference={lookupRef}
          initialEmail={lookupEmail}
          onOrderUpdated={(updated) => {
            setCurrentOrder(updated);
            void loadPlans();
          }}
          onBackToPlans={() => handleNavigate('store', 'plans')}
        />
      )}

      {view === 'admin' && (
        <AdminView
          adminToken={adminToken}
          onTokenChange={setAdminToken}
          onPlansChanged={() => void loadPlans()}
        />
      )}
    </div>
  );
}
