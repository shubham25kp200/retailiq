import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Check,
  FileSpreadsheet,
  Layers,
  MonitorSmartphone,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import type { PricingPlanConfig, User } from '../types/retailiq';
import { apiFetch, setStoredToken } from '../services/api';
import { formatINR } from '../utils/format';

interface LandingPageProps {
  onAuthenticated: (user: User) => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onAuthenticated }) => {
  const [plans, setPlans] = useState<PricingPlanConfig[]>([]);
  const [authModal, setAuthModal] = useState<'login' | 'register' | 'forgot' | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [gstin, setGstin] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [contactForm, setContactForm] = useState({ name: '', email: '', phone: '', message: '' });
  const [contactError, setContactError] = useState<string | null>(null);
  const [contactSuccess, setContactSuccess] = useState(false);

  useEffect(() => {
    apiFetch<PricingPlanConfig[]>('/api/pricing')
      .then(setPlans)
      .catch(() => {});
  }, []);

  const handleDemoExplore = async () => {
    setLoading(true);
    setAuthError(null);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/demo-login', { method: 'POST' });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to start demo session');
      setAuthModal('login');
    } finally {
      setLoading(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    setLoading(true);
    try {
      if (authModal === 'login') {
        const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setStoredToken(res.token);
        onAuthenticated(res.user);
      } else if (authModal === 'register') {
        const res = await apiFetch<{ token: string; user: User }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ name, email, password, businessName, gstin, timezone: 'Asia/Kolkata' }),
        });
        setStoredToken(res.token);
        onAuthenticated(res.user);
      } else if (authModal === 'forgot') {
        const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setAuthNotice(res.message);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleContactSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setContactError(null);
    if (!contactForm.name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactForm.email)) {
      setContactError('Please enter your name and a valid email address.');
      return;
    }
    if (contactForm.message.trim().length < 10) {
      setContactError('Please describe your store setup or inquiry (at least 10 characters).');
      return;
    }
    setContactSuccess(true);
    setContactForm({ name: '', email: '', phone: '', message: '' });
  };

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a href="#home" className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            RetailIQ
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#home" className="hover:text-blue-700 transition-colors whitespace-nowrap shrink-0">Home</a>
            <a href="#features" className="hover:text-blue-700 transition-colors whitespace-nowrap shrink-0">Features</a>
            <a href="#how-it-works" className="hover:text-blue-700 transition-colors whitespace-nowrap shrink-0">How It Works</a>
            <a href="#pricing" className="hover:text-blue-700 transition-colors whitespace-nowrap shrink-0">Pricing</a>
            <a href="#contact" className="hover:text-blue-700 transition-colors whitespace-nowrap shrink-0">Contact</a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setAuthError(null);
                setAuthNotice(null);
                setAuthModal('login');
              }}
              className="px-3.5 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Login
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthError(null);
                setAuthNotice(null);
                setAuthModal('register');
              }}
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
            >
              Get Started
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="home" className="border-b border-slate-200 bg-slate-50/60">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-stretch gap-12 px-6 py-16 lg:grid-cols-12 lg:py-20">
          <div className="flex flex-col justify-center lg:col-span-5">
            <p className="text-xs font-medium tracking-wide text-blue-700">
              Built for Indian Retail Stores · INR Analytics · POS Ready
            </p>
            <h1 className="mt-3 font-display text-4xl font-bold tracking-tight text-slate-950 sm:text-5xl text-balance leading-[1.1]">
              Smarter Retail Decisions. Powered by AI.
            </h1>
            <p className="mt-5 text-base leading-relaxed text-slate-600">
              Track your sales, understand your business performance and predict future revenue using AI-powered analytics. Know exactly which products to buy in bulk next month before stockouts cost you customers.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setAuthModal('register')}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
              >
                Get Started Free
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={handleDemoExplore}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                {loading ? 'Opening Workspace...' : 'Explore Dashboard'}
              </button>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500">
              <span>Prophet, XGBoost &amp; Random Forest</span>
              <span aria-hidden="true">·</span>
              <span>Indian Rupee (₹) P&amp;L</span>
              <span aria-hidden="true">·</span>
              <span>Read-only POS Connector</span>
            </div>
          </div>

          {/* Live Interactive Preview of the Actual RetailIQ Purchase Planner & Dashboard */}
          <div className="lg:col-span-7">
            <div className="h-full rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">Live Preview · AI Purchase Planner &amp; Store KPIs</p>
                  <p className="font-display text-sm font-semibold text-slate-900">Sharma Kirana &amp; Supermart — Next Month Plan</p>
                </div>
                <button
                  type="button"
                  onClick={handleDemoExplore}
                  className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap shrink-0"
                >
                  Open Live Workspace →
                </button>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-xs text-slate-500">30-Day Revenue</p>
                  <p className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">₹6,42,850</p>
                  <p className="mt-0.5 text-xs font-medium text-emerald-700">+14.2% vs prior</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-xs text-slate-500">Net Profit</p>
                  <p className="mt-1 font-mono text-base font-semibold text-emerald-700 tabular-nums">₹98,420</p>
                  <p className="mt-0.5 text-xs font-medium text-slate-500">15.3% margin</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-xs text-slate-500">Bulk Order Budget</p>
                  <p className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">₹2,50,000</p>
                  <p className="mt-0.5 text-xs font-medium text-blue-700">84% utilized</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-xs text-slate-500">Best Forecast Model</p>
                  <p className="mt-1 font-display text-base font-semibold text-slate-900">XGBoost</p>
                  <p className="mt-0.5 text-xs font-medium text-slate-500">92.4% accuracy</p>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 font-medium">Top Product to Stock Up</th>
                      <th className="py-2 text-right font-medium">Predicted Demand</th>
                      <th className="py-2 text-right font-medium">Stock</th>
                      <th className="py-2 text-right font-medium">Buy Qty</th>
                      <th className="py-2 text-right font-medium">Est. Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    <tr>
                      <td className="py-2.5 font-medium text-slate-900">India Gate Basmati Rice (5 kg)</td>
                      <td className="py-2.5 text-right font-mono text-slate-700">438 bags</td>
                      <td className="py-2.5 text-right font-mono text-slate-600">120</td>
                      <td className="py-2.5 text-right font-mono font-semibold text-blue-700">345</td>
                      <td className="py-2.5 text-right font-mono text-slate-900">₹1,12,125</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 font-medium text-slate-900">Amul Taaza Toned Milk (1 L)</td>
                      <td className="py-2.5 text-right font-mono text-slate-700">1,180 packs</td>
                      <td className="py-2.5 text-right font-mono text-slate-600">165</td>
                      <td className="py-2.5 text-right font-mono font-semibold text-blue-700">1,010</td>
                      <td className="py-2.5 text-right font-mono text-slate-900">₹46,460</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 font-medium text-slate-900">Fortune Sunlite Refined Oil (1 L)</td>
                      <td className="py-2.5 text-right font-mono text-slate-700">512 pouches</td>
                      <td className="py-2.5 text-right font-mono text-slate-600">145</td>
                      <td className="py-2.5 text-right font-mono font-semibold text-blue-700">378</td>
                      <td className="py-2.5 text-right font-mono text-slate-900">₹44,604</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 font-medium text-slate-900">Tata Tea Premium (500 g)</td>
                      <td className="py-2.5 text-right font-mono text-slate-700">294 packs</td>
                      <td className="py-2.5 text-right font-mono text-slate-600">62</td>
                      <td className="py-2.5 text-right font-mono font-semibold text-blue-700">258</td>
                      <td className="py-2.5 text-right font-mono text-slate-900">₹54,180</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Core Capabilities */}
      <section id="features" className="mx-auto max-w-7xl px-6 py-20">
        <div className="max-w-2xl">
          <h2 className="font-display text-3xl font-bold tracking-tight text-slate-950 text-balance">
            Every workflow from billing counter to bulk procurement
          </h2>
          <p className="mt-3 text-base text-slate-600">
            Designed for Indian kirana stores, supermarkets, and multi-branch retailers who need accurate INR profit tracking and practical stock recommendations.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: TrendingUp,
              title: 'AI Purchase Planner',
              desc: 'Predict next-month demand per SKU, calculate safety stock from lead time, and build budget-checked bulk orders.',
              span: 'lg:col-span-2',
            },
            {
              icon: BarChart3,
              title: 'Real-Time Sales Tracking',
              desc: 'Monitor Today, Yesterday, 7-day, 30-day, and 90-day revenue with live POS updates.',
              span: '',
            },
            {
              icon: Layers,
              title: 'AI Sales Forecasting',
              desc: 'Compare Prophet, XGBoost, and Random Forest with MAE, RMSE, and MAPE accuracy metrics.',
              span: '',
            },
            {
              icon: FileSpreadsheet,
              title: 'Sales Report Analyzer',
              desc: 'Upload CSV, Excel, or PDF sales sheets for automated column mapping and profit recommendations.',
              span: '',
            },
            {
              icon: Boxes,
              title: 'Inventory & Low-Stock Alerts',
              desc: 'Automatically deduct stock on completed sales, track valuation in ₹, and inspect stock movements.',
              span: '',
            },
            {
              icon: MonitorSmartphone,
              title: 'POS Billing Computer Connector',
              desc: 'Connect local MySQL/PostgreSQL billing computers over read-only HTTPS with duplicate protection.',
              span: 'lg:col-span-2',
            },
            {
              icon: ShieldCheck,
              title: 'Profit, Loss & Tax-Ready Exports',
              desc: 'Calculate COGS, gross profit, operating expenses, and export formatted PDF, Excel, and CSV reports.',
              span: 'lg:col-span-2',
            },
            {
              icon: BarChart3,
              title: 'Product & Category Analytics',
              desc: 'Compare individual SKU velocity, margin contribution, payment methods, and store counter performance.',
              span: 'lg:col-span-2',
            },
          ].map((f) => {
            const Icon = f.icon;
            return (
              <div
                key={f.title}
                className={`rounded-xl border border-slate-200 bg-white p-6 ${f.span}`}
              >
                <Icon className="h-5 w-5 text-blue-700" />
                <h3 className="mt-4 font-display text-base font-semibold text-slate-950">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="border-y border-slate-200 bg-slate-50/70">
        <div className="mx-auto max-w-7xl px-6 py-20">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-bold tracking-tight text-slate-950">How RetailIQ works</h2>
            <p className="mt-3 text-base text-slate-600">
              Move from raw billing data to next-month bulk purchase orders in four steps.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
            {[
              { step: '01', title: 'Connect your billing system or upload sales reports', detail: 'Link your shop billing computer via POS Connector, enter bills manually, or import CSV/Excel/PDF files.' },
              { step: '02', title: 'RetailIQ analyzes your sales data', detail: 'Revenue, COGS, discounts, gross profit, operating expenses, and net profit update automatically in INR.' },
              { step: '03', title: 'AI models predict future sales', detail: 'Prophet, XGBoost, and Random Forest evaluate seasonality, weekday spikes, and 90-day velocity.' },
              { step: '04', title: 'Make better business decisions', detail: 'Review top products to stock up next month, adjust supplier prices, and export budget-checked purchase plans.' },
            ].map((item) => (
              <div key={item.step} className="rounded-xl border border-slate-200 bg-white p-6">
                <span className="font-mono text-sm font-semibold text-blue-700">{item.step}.</span>
                <h3 className="mt-3 font-display text-base font-semibold text-slate-950">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="mx-auto max-w-7xl px-6 py-20">
        <div className="max-w-2xl">
          <h2 className="font-display text-3xl font-bold tracking-tight text-slate-950">Transparent Indian Rupee pricing</h2>
          <p className="mt-3 text-base text-slate-600">
            Plans and feature limits are configured via server configuration. Online payment gateway integration is disabled in this environment; all accounts start with full evaluation access.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {plans.map((plan) => (
            <div
              key={plan.id}
              className={`flex flex-col justify-between rounded-xl border p-7 ${
                plan.highlighted ? 'border-blue-700 bg-slate-950 text-white' : 'border-slate-200 bg-white text-slate-900'
              }`}
            >
              <div>
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="font-display text-xl font-bold">{plan.name}</h3>
                  {plan.highlighted && <span className="text-xs font-medium text-blue-300">Most Popular</span>}
                </div>
                <p className={`mt-1 text-sm ${plan.highlighted ? 'text-slate-300' : 'text-slate-600'}`}>{plan.audience}</p>

                <div className="mt-6 flex items-baseline gap-1">
                  <span className="font-display text-3xl font-bold tabular-nums">
                    {formatINR(plan.monthlyPriceInr, 0)}
                  </span>
                  <span className={`text-sm ${plan.highlighted ? 'text-slate-400' : 'text-slate-500'}`}>/month</span>
                </div>
                <p className={`mt-1 text-xs ${plan.highlighted ? 'text-slate-400' : 'text-slate-500'}`}>{plan.billingNote}</p>

                <div className={`mt-6 space-y-2 border-y py-4 text-xs ${plan.highlighted ? 'border-slate-800 text-slate-300' : 'border-slate-200 text-slate-600'}`}>
                  <div className="flex justify-between"><span>Catalog</span><span className="font-medium">{plan.limits.products}</span></div>
                  <div className="flex justify-between"><span>POS Sync</span><span className="font-medium">{plan.limits.posTerminals}</span></div>
                  <div className="flex justify-between"><span>Forecasting</span><span className="font-medium">{plan.limits.forecastHorizon}</span></div>
                  <div className="flex justify-between"><span>Exports</span><span className="font-medium">{plan.limits.exports}</span></div>
                </div>

                <ul className="mt-6 space-y-2.5 text-sm">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5">
                      <Check className={`mt-0.5 h-4 w-4 shrink-0 ${plan.highlighted ? 'text-blue-400' : 'text-blue-700'}`} />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => setAuthModal('register')}
                className={`mt-8 w-full rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${
                  plan.highlighted
                    ? 'bg-blue-600 text-white hover:bg-blue-500'
                    : 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
                }`}
              >
                {plan.monthlyPriceInr === 0 ? 'Start Free Account' : 'Create Store Account'}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Contact */}
      <section id="contact" className="border-t border-slate-200 bg-slate-50/70">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-12 px-6 py-20 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <h2 className="font-display text-3xl font-bold tracking-tight text-slate-950">Need help connecting your billing counter?</h2>
            <p className="mt-3 text-base text-slate-600">
              Share your POS software or database type (MySQL, PostgreSQL, or CSV export) and our team will guide your setup.
            </p>
            <div className="mt-6 space-y-2 text-sm text-slate-600">
              <p>Email: support@retailiq.in</p>
              <p>Business Hours: Mon–Sat, 9:30 AM – 7:00 PM IST</p>
            </div>
          </div>

          <form onSubmit={handleContactSubmit} className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Your Name</label>
                <input
                  type="text"
                  value={contactForm.name}
                  onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                  placeholder="Rajesh Sharma"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Email Address</label>
                <input
                  type="email"
                  value={contactForm.email}
                  onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                  placeholder="owner@store.in"
                />
              </div>
            </div>
            <div className="mt-4">
              <label className="block text-xs font-medium text-slate-700">Store / POS Details</label>
              <textarea
                rows={3}
                value={contactForm.message}
                onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                placeholder="Tell us your billing software or monthly SKU volume..."
              />
            </div>
            {contactError && <p className="mt-3 text-xs font-medium text-red-600">{contactError}</p>}
            {contactSuccess && (
              <p className="mt-3 text-xs font-medium text-emerald-700">
                Inquiry recorded. You can also explore the live workspace immediately using Explore Dashboard.
              </p>
            )}
            <button
              type="submit"
              className="mt-5 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors"
            >
              Send Inquiry
            </button>
          </form>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-6 py-8 text-xs text-slate-500 sm:flex-row sm:items-center">
          <p className="font-medium text-slate-700">RetailIQ · © {new Date().getFullYear()} RetailIQ Analytics. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-6">
            <a href="#home" className="hover:text-slate-900">About</a>
            <a href="#features" className="hover:text-slate-900">Features</a>
            <a href="#contact" className="hover:text-slate-900">Contact</a>
            <a href="#pricing" className="hover:text-slate-900">Privacy Policy</a>
            <a href="#pricing" className="hover:text-slate-900">Terms &amp; Conditions</a>
          </div>
        </div>
      </footer>

      {/* Auth Modal */}
      {authModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="font-display text-lg font-bold text-slate-950">
                {authModal === 'login' ? 'Sign in to RetailIQ' : authModal === 'register' ? 'Create Store Account' : 'Reset Password'}
              </h2>
              <button type="button" onClick={() => setAuthModal(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="mt-4 space-y-3.5">
              {authModal === 'register' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Your Full Name</label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                      placeholder="Rajesh Sharma"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Shop / Business Name</label>
                    <input
                      type="text"
                      required
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                      placeholder="Sharma Kirana & Supermart"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">GSTIN (Optional)</label>
                    <input
                      type="text"
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                      placeholder="27AABCS1429B1Z5"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700">Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                  placeholder="demo@retailiq.in"
                />
              </div>

              {authModal !== 'forgot' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700">Password</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                    placeholder="••••••••"
                  />
                </div>
              )}

              {authError && <p className="text-xs font-medium text-red-600">{authError}</p>}
              {authNotice && <p className="text-xs font-medium text-emerald-700">{authNotice}</p>}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 transition-colors"
              >
                {loading
                  ? 'Please wait...'
                  : authModal === 'login'
                    ? 'Sign In'
                    : authModal === 'register'
                      ? 'Create Account'
                      : 'Send Reset Link'}
              </button>
            </form>

            <div className="mt-4 border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={loading}
                onClick={handleDemoExplore}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors"
              >
                Instant 1-Click Demo Workspace (demo@retailiq.in)
              </button>

              <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                {authModal === 'login' ? (
                  <>
                    <button type="button" onClick={() => setAuthModal('forgot')} className="hover:text-blue-700">
                      Forgot password?
                    </button>
                    <button type="button" onClick={() => setAuthModal('register')} className="font-semibold text-blue-700">
                      Create account
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setAuthModal('login')} className="font-semibold text-blue-700">
                    Already have an account? Sign in
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
