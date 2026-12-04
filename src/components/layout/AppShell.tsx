import React, { useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  CalendarClock,
  ClipboardList,
  CreditCard,
  FileCheck2,
  FlaskConical,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  Search,
  Settings,
  ShieldAlert,
  Stethoscope,
  TestTube2,
  Users,
  UserCog,
  X,
} from 'lucide-react';
import { BRAND_IDENTITY } from '../../../shared/brand';
import { PERMISSIONS, PermissionCode } from '../../../shared/permissions';
import { apiRequest } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Button, FormField, Input, Modal, StatusBadge } from '../ui/Primitives';
import { useToast } from '../ui/ToastContext';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  permission: PermissionCode | PermissionCode[];
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Overview',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, permission: PERMISSIONS.DASHBOARD_VIEW },
    ],
  },
  {
    title: 'Front Desk',
    items: [
      { to: '/patients', label: 'Patients', icon: Users, permission: PERMISSIONS.PATIENTS_VIEW },
      { to: '/appointments', label: 'Appointments & Visits', icon: CalendarClock, permission: [PERMISSIONS.APPOINTMENTS_VIEW, PERMISSIONS.VISITS_VIEW] },
      { to: '/orders', label: 'Test Orders', icon: ClipboardList, permission: PERMISSIONS.ORDERS_VIEW },
      { to: '/billing', label: 'Billing & Payments', icon: CreditCard, permission: PERMISSIONS.BILLING_VIEW },
    ],
  },
  {
    title: 'Laboratory',
    items: [
      { to: '/samples', label: 'Sample Collection', icon: TestTube2, permission: PERMISSIONS.SAMPLES_VIEW },
      { to: '/laboratory', label: 'Lab Work Queue', icon: FlaskConical, permission: PERMISSIONS.LAB_VIEW },
      { to: '/reports', label: 'Verification & Reports', icon: FileCheck2, permission: [PERMISSIONS.RESULTS_VERIFY, PERMISSIONS.REPORTS_VIEW] },
    ],
  },
  {
    title: 'Operations',
    items: [
      { to: '/catalog', label: 'Test Catalog', icon: Activity, permission: PERMISSIONS.CATALOG_VIEW },
      { to: '/doctors', label: 'Doctors & Referrers', icon: Stethoscope, permission: PERMISSIONS.DOCTORS_VIEW },
      { to: '/inventory', label: 'Inventory & Suppliers', icon: Package, permission: [PERMISSIONS.INVENTORY_VIEW, PERMISSIONS.SUPPLIERS_VIEW] },
      { to: '/expenses', label: 'Expenses', icon: Receipt, permission: PERMISSIONS.EXPENSES_VIEW },
      { to: '/finance', label: 'Finance Reports', icon: BarChart3, permission: PERMISSIONS.FINANCE_VIEW },
    ],
  },
  {
    title: 'Administration',
    items: [
      { to: '/staff', label: 'Staff & RBAC', icon: UserCog, permission: [PERMISSIONS.STAFF_VIEW, PERMISSIONS.ROLES_MANAGE, PERMISSIONS.USERS_MANAGE] },
      { to: '/audit', label: 'Audit Logs', icon: ShieldAlert, permission: PERMISSIONS.AUDIT_VIEW },
      { to: '/settings', label: 'Settings & Backups', icon: Settings, permission: [PERMISSIONS.SETTINGS_VIEW, PERMISSIONS.BACKUPS_VIEW] },
    ],
  },
];

interface SearchResults {
  patients: Array<{ id: string; patient_code: string; full_name: string; phone: string }>;
  orders: Array<{ id: string; order_number: string; status: string; patient_name: string }>;
  invoices: Array<{ id: string; invoice_number: string; payment_status: string; due_amount: string; patient_name: string }>;
  reports: Array<{ id: string; report_number: string; version: number; status: string; patient_name: string }>;
  doctors: Array<{ id: string; doctor_code: string; full_name: string; specialization: string | null }>;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, can, logout, refetchSession } = useAuth();
  const { notify } = useToast();
  const mustChangePassword = Boolean(user?.mustChangePassword);
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPw, setChangingPw] = useState(false);

  const visibleGroups = useMemo(() => {
    return NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => can(item.permission)),
    })).filter((group) => group.items.length > 0);
  }, [can]);

  const currentTitle = useMemo(() => {
    for (const group of NAV_GROUPS) {
      for (const item of group.items) {
        if (item.to === '/' && location.pathname === '/') return item.label;
        if (item.to !== '/' && location.pathname.startsWith(item.to)) return item.label;
      }
    }
    return BRAND_IDENTITY.displayName;
  }, [location.pathname]);

  const { data: searchData } = useQuery({
    queryKey: ['global-search', searchTerm],
    queryFn: async () => {
      const res = await apiRequest<SearchResults>(
        `/api/v1/analytics/search?q=${encodeURIComponent(searchTerm.trim())}`
      );
      return res.data;
    },
    enabled: can(PERMISSIONS.SEARCH_GLOBAL) && searchTerm.trim().length >= 2,
  });

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangingPw(true);
    try {
      await apiRequest('/api/v1/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      await refetchSession();
      notify('success', 'Password updated successfully.');
      setPasswordModalOpen(false);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setChangingPw(false);
    }
  };

  const navContent = (
    <div className="flex flex-col h-full bg-[#123C32] text-[#F7F9F8] border-r border-[#1C4E42]">
      <div className="h-[var(--header-height)] shrink-0 flex items-center justify-between px-4 bg-white border-b border-[#E8EDE9]">
        <NavLink
          to="/"
          onClick={() => setMobileNavOpen(false)}
          className="flex items-center gap-3 min-w-0"
        >
          <img
            src={BRAND_IDENTITY.logoFullPath}
            alt={BRAND_IDENTITY.businessName}
            className="h-10 w-auto max-w-[168px] object-contain shrink-0"
          />
        </NavLink>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden rounded-md p-1.5 text-[#78847D] hover:bg-[#F7F9F8] hover:text-[#17251F] shrink-0 cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {visibleGroups.map((group) => (
          <div key={group.title}>
            <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#92B5A7]">
              {group.title}
            </p>
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.to === '/'}
                      onClick={() => setMobileNavOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 rounded-lg px-3 py-2 min-h-[38px] text-sm font-medium transition-colors whitespace-nowrap ${
                          isActive
                            ? 'bg-[#16834B] text-white'
                            : 'text-[#DFECE6] hover:bg-[#194E41] hover:text-white'
                        }`
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-[#1C4E42] p-4 space-y-3 bg-[#0F332A]">
        <div className="text-xs leading-snug min-w-0">
          <p className="font-semibold text-white truncate">{user?.fullName}</p>
          <p className="text-[#9BBDB0] truncate mt-0.5">
            {user?.roles.map((r) => r.name).join(', ') || 'Staff'}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-center text-xs text-[#DFECE6] hover:bg-[#194E41] hover:text-white"
            onClick={() => setPasswordModalOpen(true)}
          >
            <KeyRound className="h-3.5 w-3.5 shrink-0" />
            Password
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-center text-xs text-[#F9B4BA] hover:bg-[#D92332]/20 hover:text-white"
            onClick={() => logout()}
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            Sign Out
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F7F9F8] text-[#17251F] overflow-x-clip">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:block w-[var(--sidebar-width)] shrink-0 sticky top-0 h-screen overflow-hidden">
        {navContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="no-print fixed inset-0 z-[var(--z-drawer)] lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#123C32]/45"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-[var(--sidebar-width)] max-w-[85vw] h-full overflow-hidden">
            {navContent}
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print sticky top-0 z-[var(--z-header)] h-[var(--header-height)] shrink-0 flex items-center justify-between gap-3 sm:gap-4 border-b border-[#E8EDE9] bg-white px-4 sm:px-6">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-lg p-2 -ml-1 text-[#123C32] hover:bg-[#EAF4EE] shrink-0 cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <img
              src={BRAND_IDENTITY.logoFullPath}
              alt={BRAND_IDENTITY.businessName}
              className="lg:hidden h-8 w-auto max-w-[112px] object-contain shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="hidden sm:flex items-center gap-1.5 text-xs text-[#78847D] leading-tight">
                <span className="shrink-0">{BRAND_IDENTITY.displayName}</span>
                <span aria-hidden="true">/</span>
                <span className="truncate">{currentTitle}</span>
              </div>
              <h1 className="text-base sm:text-lg font-semibold text-[#17251F] leading-tight truncate">
                {currentTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {can(PERMISSIONS.SEARCH_GLOBAL) && (
              <div className="relative hidden md:block w-60 lg:w-72 xl:w-80">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#78847D]" />
                <input
                  type="search"
                  value={searchTerm}
                  onFocus={() => setSearchOpen(true)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setSearchOpen(false);
                  }}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setSearchOpen(true);
                  }}
                  placeholder="Search patient, order, invoice, report..."
                  aria-label="Global search"
                  className="w-full rounded-lg border border-[#D5DFD9] bg-[#F7F9F8] pl-9 pr-3 py-1.5 text-sm text-[#17251F] placeholder:text-[#78847D] focus:bg-white focus:border-[#16834B] focus:outline-none min-h-[38px]"
                />
                {searchOpen && searchTerm.trim().length >= 2 && searchData && (
                  <div className="absolute right-0 mt-1.5 w-96 max-w-[calc(100vw-2rem)] rounded-xl border border-[#E8EDE9] bg-white shadow-[var(--shadow-popover)] p-3 z-50 max-h-96 overflow-y-auto space-y-3">
                    <div className="flex items-center justify-between border-b border-[#E8EDE9] pb-1.5">
                      <span className="text-xs font-semibold text-[#17251F]">Search Results</span>
                      <button
                        type="button"
                        onClick={() => setSearchOpen(false)}
                        className="text-xs text-[#78847D] hover:text-[#17251F] cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                    {searchData.patients.length === 0 &&
                    searchData.orders.length === 0 &&
                    searchData.invoices.length === 0 &&
                    searchData.reports.length === 0 &&
                    searchData.doctors.length === 0 ? (
                      <p className="text-xs text-[#78847D] py-3 text-center">No matching records found.</p>
                    ) : (
                      <>
                        {searchData.patients.length > 0 && (
                          <div>
                            <p className="text-[11px] font-semibold text-[#78847D] mb-1">Patients</p>
                            {searchData.patients.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => {
                                  setSearchOpen(false);
                                  navigate(`/patients?selected=${p.id}`);
                                }}
                                className="w-full text-left px-2 py-1.5 rounded-md hover:bg-[#EAF4EE] flex items-center justify-between gap-2 text-xs cursor-pointer"
                              >
                                <span className="font-medium text-[#17251F] truncate">{p.full_name}</span>
                                <span className="font-mono text-[#78847D] shrink-0">{p.patient_code}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        {searchData.orders.length > 0 && (
                          <div>
                            <p className="text-[11px] font-semibold text-[#78847D] mb-1">Test Orders</p>
                            {searchData.orders.map((o) => (
                              <button
                                key={o.id}
                                type="button"
                                onClick={() => {
                                  setSearchOpen(false);
                                  navigate(`/orders?selected=${o.id}`);
                                }}
                                className="w-full text-left px-2 py-1.5 rounded-md hover:bg-[#EAF4EE] flex items-center justify-between gap-2 text-xs cursor-pointer"
                              >
                                <span className="font-mono font-medium text-[#17251F] truncate">{o.order_number}</span>
                                <StatusBadge status={o.status} />
                              </button>
                            ))}
                          </div>
                        )}
                        {searchData.invoices.length > 0 && (
                          <div>
                            <p className="text-[11px] font-semibold text-[#78847D] mb-1">Invoices</p>
                            {searchData.invoices.map((inv) => (
                              <button
                                key={inv.id}
                                type="button"
                                onClick={() => {
                                  setSearchOpen(false);
                                  navigate(`/billing?selected=${inv.id}`);
                                }}
                                className="w-full text-left px-2 py-1.5 rounded-md hover:bg-[#EAF4EE] flex items-center justify-between gap-2 text-xs cursor-pointer"
                              >
                                <span className="font-mono font-medium text-[#17251F] truncate">{inv.invoice_number}</span>
                                <StatusBadge status={inv.payment_status} />
                              </button>
                            ))}
                          </div>
                        )}
                        {searchData.reports.length > 0 && (
                          <div>
                            <p className="text-[11px] font-semibold text-[#78847D] mb-1">Reports</p>
                            {searchData.reports.map((r) => (
                              <button
                                key={r.id}
                                type="button"
                                onClick={() => {
                                  setSearchOpen(false);
                                  navigate(`/reports?reportId=${r.id}`);
                                }}
                                className="w-full text-left px-2 py-1.5 rounded-md hover:bg-[#EAF4EE] flex items-center justify-between gap-2 text-xs cursor-pointer"
                              >
                                <span className="font-mono font-medium text-[#17251F] truncate">
                                  {r.report_number} (v{r.version})
                                </span>
                                <StatusBadge status={r.status} />
                              </button>
                            ))}
                          </div>
                        )}
                        {searchData.doctors.length > 0 && (
                          <div>
                            <p className="text-[11px] font-semibold text-[#78847D] mb-1">Doctors</p>
                            {searchData.doctors.map((d) => (
                              <button
                                key={d.id}
                                type="button"
                                onClick={() => {
                                  setSearchOpen(false);
                                  navigate('/doctors');
                                }}
                                className="w-full text-left px-2 py-1.5 rounded-md hover:bg-[#EAF4EE] flex items-center justify-between gap-2 text-xs cursor-pointer"
                              >
                                <span className="font-medium text-[#17251F] truncate">{d.full_name}</span>
                                <span className="text-[#78847D] shrink-0">{d.specialization || d.doctor_code}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 w-full max-w-[var(--page-max-width)] mx-auto px-4 py-5 sm:px-6 sm:py-6">
          {mustChangePassword ? (
            <div className="dcms-card p-8 text-center max-w-lg mx-auto my-8">
              <h2 className="text-base font-semibold text-[#17251F]">Password Change Required</h2>
              <p className="text-sm text-[#78847D] mt-1">
                Update your temporary account password before accessing clinical modules.
              </p>
            </div>
          ) : (
            children
          )}
        </main>

        <footer className="no-print border-t border-[#E8EDE9] bg-white px-4 sm:px-6 py-3.5 text-xs text-[#78847D]">
          <div className="max-w-[var(--page-max-width)] mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="min-w-0">
              <span className="font-semibold text-[#123C32]">{BRAND_IDENTITY.businessName}</span>
              {' · '}
              <span>{BRAND_IDENTITY.businessType}</span>
              <span className="hidden md:inline">{` · ${BRAND_IDENTITY.address}`}</span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span className="font-mono tabular-nums text-[#17251F]">{BRAND_IDENTITY.phone}</span>
              <span aria-hidden="true">·</span>
              <a
                href={BRAND_IDENTITY.website}
                target="_blank"
                rel="noreferrer"
                className="text-[#16834B] hover:underline"
              >
                {BRAND_IDENTITY.websiteLabel}
              </a>
            </div>
          </div>
        </footer>
      </div>

      <Modal
        open={mustChangePassword || passwordModalOpen}
        onClose={() => {
          if (!mustChangePassword) setPasswordModalOpen(false);
        }}
        dismissible={!mustChangePassword}
        title={mustChangePassword ? 'Required: Set a New Password' : 'Change Account Password'}
        subtitle={
          mustChangePassword
            ? 'Your account requires a password change before accessing the system.'
            : 'Updating your password invalidates all other active sessions.'
        }
        maxWidth="max-w-md"
      >
        <form onSubmit={handlePasswordChange} className="space-y-4">
          <FormField label="Current Password" required htmlFor="cp-current">
            <Input
              id="cp-current"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </FormField>
          <FormField label="New Password" required htmlFor="cp-new" hint="Minimum 10 characters">
            <Input
              id="cp-new"
              type="password"
              required
              minLength={10}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            {mustChangePassword ? (
              <Button type="button" variant="secondary" onClick={() => logout()}>
                Sign Out
              </Button>
            ) : (
              <Button type="button" variant="secondary" onClick={() => setPasswordModalOpen(false)}>
                Cancel
              </Button>
            )}
            <Button type="submit" loading={changingPw}>
              Update Password
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
