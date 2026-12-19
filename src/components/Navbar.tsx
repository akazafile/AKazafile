import { Menu, X } from 'lucide-react';
import { useState } from 'react';

export type AppView = 'store' | 'checkout' | 'order' | 'admin';

interface NavbarProps {
  activeView: AppView;
  onNavigate: (view: AppView, sectionId?: string) => void;
  onStartBuy: () => void;
}

export function Navbar({ activeView, onNavigate, onStartBuy }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleNav = (view: AppView, sectionId?: string) => {
    setMobileOpen(false);
    onNavigate(view, sectionId);
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-800/80 bg-[#070B12]/92 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => handleNav('store')}
          className="font-display text-xl font-bold tracking-tight text-[#F8FAFC] hover:text-[#FBBF24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          AK File
        </button>

        {/* Zone 2: Clean single-line text nav links */}
        <nav aria-label="Primary" className="hidden md:flex items-center gap-7 text-sm font-medium">
          <button
            type="button"
            onClick={() => handleNav('store', 'plans')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeView === 'store'
                ? 'text-[#F8FAFC] hover:text-[#FBBF24]'
                : 'text-slate-400 hover:text-[#F8FAFC]'
            }`}
          >
            Plans
          </button>
          <button
            type="button"
            onClick={() => handleNav('store', 'how-it-works')}
            className="text-slate-400 hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            How It Works
          </button>
          <button
            type="button"
            onClick={() => handleNav('order')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeView === 'order'
                ? 'text-[#38BDF8]'
                : 'text-slate-400 hover:text-[#F8FAFC]'
            }`}
          >
            Order Lookup
          </button>
          <button
            type="button"
            onClick={() => handleNav('admin')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeView === 'admin'
                ? 'text-[#F59E0B]'
                : 'text-slate-400 hover:text-[#F8FAFC]'
            }`}
          >
            Admin
          </button>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onStartBuy();
            }}
            className="hidden sm:inline-flex items-center justify-center rounded-lg bg-[#F59E0B] px-4 py-2 text-sm font-semibold text-[#070B12] hover:bg-[#FBBF24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Buy Key
          </button>
          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex md:hidden items-center justify-center rounded-lg border border-slate-800 bg-[#0C121D] p-2 text-slate-200 hover:bg-[#111A29] transition-colors min-h-[44px] min-w-[44px]"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-slate-800/80 bg-[#0C121D] px-4 py-4">
          <nav aria-label="Mobile" className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => handleNav('store', 'plans')}
              className="w-full rounded-lg px-3 py-3 text-left text-sm font-medium text-slate-200 hover:bg-[#111A29]"
            >
              Plans
            </button>
            <button
              type="button"
              onClick={() => handleNav('store', 'how-it-works')}
              className="w-full rounded-lg px-3 py-3 text-left text-sm font-medium text-slate-200 hover:bg-[#111A29]"
            >
              How It Works
            </button>
            <button
              type="button"
              onClick={() => handleNav('order')}
              className="w-full rounded-lg px-3 py-3 text-left text-sm font-medium text-slate-200 hover:bg-[#111A29]"
            >
              Order Lookup
            </button>
            <button
              type="button"
              onClick={() => handleNav('admin')}
              className="w-full rounded-lg px-3 py-3 text-left text-sm font-medium text-slate-200 hover:bg-[#111A29]"
            >
              Admin Dashboard
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onStartBuy();
              }}
              className="mt-2 w-full rounded-lg bg-[#F59E0B] px-4 py-3 text-center text-sm font-semibold text-[#070B12] hover:bg-[#FBBF24]"
            >
              Buy License Key
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
