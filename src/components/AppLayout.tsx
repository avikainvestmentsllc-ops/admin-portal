import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { AppShellProvider, useShellState } from './AppShell';
import { Icon, type IconName } from './Icons';

type NavItem = { label: string; short: string; to: string; icon: IconName };

/** The sidebar, grouped. A new page goes into the group it belongs to; `label: null` = no heading. */
const NAV_GROUPS: { id: string; label: string | null; items: NavItem[] }[] = [
  { id: 'overview', label: null, items: [
    { label: 'Dashboard', short: 'Home', to: '/dashboard', icon: 'dashboard' },
  ] },
  { id: 'landlords', label: 'Landlords', items: [
    { label: 'Onboarding', short: 'Onboard', to: '/onboarding', icon: 'onboarding' },
    { label: 'Subscriptions', short: 'Subs', to: '/subscriptions', icon: 'subscriptions' },
    { label: 'Refund Requests', short: 'Refunds', to: '/refund-requests', icon: 'refunds' },
  ] },
  { id: 'pricing', label: 'Plans & pricing', items: [
    { label: 'Packages', short: 'Plans', to: '/packages', icon: 'packages' },
    { label: 'Add-ons', short: 'Add-ons', to: '/addons', icon: 'addons' },
    { label: 'Pricing Template', short: 'Template', to: '/pricing-terms', icon: 'pricing' },
  ] },
  { id: 'contractors', label: 'Contractors', items: [
    { label: 'Contractors', short: 'Contractors', to: '/contractors', icon: 'contractors' },
    { label: 'Platform Fees', short: 'Fees', to: '/platform-fees', icon: 'fees' },
    { label: 'Contractor Payments', short: 'Paid', to: '/contractor-payments', icon: 'fees' },
    { label: 'Accounts Receivable', short: 'A/R', to: '/receivables', icon: 'fees' },
  ] },
  { id: 'agents', label: 'Agents', items: [
    { label: 'Real Estate Agents', short: 'Agents', to: '/agents', icon: 'agents' },
  ] },
  { id: 'legal', label: 'Legal & settings', items: [
    { label: 'Terms of Service', short: 'Terms', to: '/terms-of-service', icon: 'pricing' },
    { label: 'Landlord Agreement', short: 'Landlord', to: '/landlord-terms', icon: 'pricing' },
    { label: 'Agent Agreement', short: 'Agreement', to: '/agent-terms', icon: 'pricing' },
    { label: 'Housing Codes', short: 'Codes', to: '/housing-codes', icon: 'scale' },
    { label: 'Mileage Rates', short: 'Mileage', to: '/mileage-rates', icon: 'mileage' },
  ] },
  { id: 'tools', label: 'Tools', items: [
    { label: 'Masking test', short: 'Masking', to: '/tools/masking', icon: 'shield' },
  ] },
];
const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);
const GROUPS_KEY = 'adminNavGroups';

/** Groups the admin collapsed, remembered in this browser (a convenience: everything opens without it). */
function readCollapsed(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(GROUPS_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg className={open ? 'nav-chevron open' : 'nav-chevron'} width="12" height="12" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function initials(first?: string, last?: string): string {
  const a = (first ?? '').trim()[0] ?? '';
  const b = (last ?? '').trim()[0] ?? '';
  return (a + b).toUpperCase() || 'A';
}

export function money(n: number | null | undefined): string {
  return n == null ? '—' : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function compact(n: number): string {
  return n >= 1000 ? `$${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k` : `$${Math.round(n)}`;
}

/**
 * The logged-in shell from the "Admin Portal Web" canvas: 236px navy sidebar (brand, a nav grouped into
 * collapsible sections — NAV_GROUPS — with the Onboarding badge = inactive accounts, Monthly-recurring
 * card, admin footer with sign-out), a top
 * bar with the page title / subtitle / back link / primary CTA declared by each page via
 * usePageHeader(), a bell, and the toast. Below 1024px the sidebar is a drawer and a bottom nav appears.
 */
function Shell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { header, toast, showToast, summary } = useShellState();
  // The browser tab starts with the portal ("Admin Portal - MyHouseLease · Real Estate Agents").
  useEffect(() => {
    document.title = header?.title ? `Admin Portal - MyHouseLease · ${header.title}` : 'Admin Portal - MyHouseLease';
  }, [header?.title]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const closeDrawer = () => setDrawerOpen(false);
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(readCollapsed);
  const toggleGroup = (id: string) => setCollapsed((prev) => {
    const next = { ...prev, [id]: !prev[id] };
    try { localStorage.setItem(GROUPS_KEY, JSON.stringify(next)); } catch { /* storage unavailable: not remembered */ }
    return next;
  });
  const badgeFor = (to: string) => (to === '/onboarding' ? summary?.inactiveLandlords ?? 0 : 0);

  const activeAccounts = summary?.activeLandlords ?? 0;
  const mrr = summary?.monthlyRecurringRevenue ?? 0;

  return (
    <div className="app-shell">
      {drawerOpen && <div className="sidebar-backdrop" onClick={closeDrawer} aria-hidden="true" />}

      <aside className={drawerOpen ? 'sidebar open' : 'sidebar'}>
        <div className="sidebar-brand">
          <div className="brand-mark"><Icon name="house" size={18} strokeWidth={1.8} /></div>
          <div style={{ minWidth: 0 }}>
            <h1>My House Lease®</h1>
            <p>Admin Portal</p>
          </div>
        </div>

        <nav className="sidebar-nav">
          {NAV_GROUPS.map((group) => {
            // The group holding the page on screen always stays open.
            const holdsActive = group.items.some((i) => pathname === i.to || pathname.startsWith(`${i.to}/`));
            const open = !group.label || holdsActive || !collapsed[group.id];
            const groupBadge = group.items.reduce((n, i) => n + badgeFor(i.to), 0);
            return (
              <div key={group.id} className="nav-group" data-testid={`nav-group-${group.id}`}>
                {group.label && (
                  <button type="button" className="nav-group-head" aria-expanded={open}
                    onClick={() => toggleGroup(group.id)}>
                    <span className="label">{group.label}</span>
                    {!open && groupBadge > 0 && <span className="nav-badge">{groupBadge}</span>}
                    <Chevron open={open} />
                  </button>
                )}
                {open && (
                  <div className="nav-group-items">
                    {group.items.map((item) => {
                      const badge = badgeFor(item.to);
                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          onClick={closeDrawer}
                          className={({ isActive }) => (isActive ? 'side-link active' : 'side-link')}
                        >
                          <Icon name={item.icon} />
                          <span className="label">{item.label}</span>
                          {badge > 0 && <span className="nav-badge">{badge}</span>}
                        </NavLink>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-foot">
          <div className="sidebar-mrr">
            <span className="eyebrow">Monthly recurring</span>
            <div className="value">{summary ? money(mrr) : '—'}</div>
            <div className="note">
              {summary
                ? `${activeAccounts} active account${activeAccounts === 1 ? '' : 's'} · ${compact(mrr * 12)} annualized`
                : 'Loading account summary…'}
            </div>
          </div>
          <div className="sidebar-user">
            <div className="avatar">{initials(user?.firstname, user?.lastname)}</div>
            <div className="who">
              <div className="name">{user?.firstname} {user?.lastname}</div>
              <div className="roles">{(user?.roles ?? []).join(' · ') || 'Admin'}</div>
            </div>
            <button className="logout" onClick={logout} title="Sign out" aria-label="Sign out">
              <Icon name="logout" size={16} />
            </button>
          </div>
        </div>
      </aside>

      <div className="main-wrap">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="icon-btn menu-btn"
              aria-label="Open navigation menu"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen((o) => !o)}
            >
              <Icon name={drawerOpen ? 'close' : 'menu'} size={18} />
            </button>
            <div className="topbar-title-block">
              {header?.backLabel && (
                <button className="topbar-back" onClick={() => (header.onBack ? header.onBack() : navigate(-1))}>
                  ‹ {header.backLabel}
                </button>
              )}
              <h2 className="topbar-title">{header?.title ?? 'Admin Portal'}</h2>
              {header?.subtitle && <p className="topbar-sub">{header.subtitle}</p>}
            </div>
          </div>
          <div className="topbar-right">
            <button className="bell" aria-label="Notifications" onClick={() => showToast('Notifications are on their way — nothing needs you right now.')}>
              <Icon name="bell" />
            </button>
            {header?.cta && (
              <button className="cta" onClick={header.cta.onClick}>{header.cta.label}</button>
            )}
          </div>
        </header>

        <main className="page">
          <Outlet />
        </main>
      </div>

      <nav className="bottom-nav">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => (isActive ? 'bottom-link active' : 'bottom-link')}
          >
            <Icon name={item.icon} size={18} />
            {item.short}
          </NavLink>
        ))}
      </nav>

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

export default function AppLayout() {
  return (
    <AppShellProvider>
      <Shell />
    </AppShellProvider>
  );
}
