import React, { Suspense, lazy } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { PERMISSIONS, PermissionCode } from '../shared/permissions';
import { AppShell } from './components/layout/AppShell';
import { EmptyState, LoadingState } from './components/ui/Primitives';
import { ToastProvider } from './components/ui/ToastContext';
import { AuthProvider, useAuth } from './lib/auth';
import { LoginPage } from './pages/LoginPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const PatientsPage = lazy(() => import('./pages/PatientsPage').then((m) => ({ default: m.PatientsPage })));
const AppointmentsPage = lazy(() => import('./pages/AppointmentsPage').then((m) => ({ default: m.AppointmentsPage })));
const OrdersPage = lazy(() => import('./pages/OrdersPage').then((m) => ({ default: m.OrdersPage })));
const BillingPage = lazy(() => import('./pages/BillingPage').then((m) => ({ default: m.BillingPage })));
const SamplesPage = lazy(() => import('./pages/SamplesPage').then((m) => ({ default: m.SamplesPage })));
const LaboratoryPage = lazy(() => import('./pages/LaboratoryPage').then((m) => ({ default: m.LaboratoryPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const CatalogPage = lazy(() => import('./pages/CatalogPage').then((m) => ({ default: m.CatalogPage })));
const DoctorsPage = lazy(() => import('./pages/DoctorsPage').then((m) => ({ default: m.DoctorsPage })));
const InventoryPage = lazy(() => import('./pages/InventoryPage').then((m) => ({ default: m.InventoryPage })));
const ExpensesPage = lazy(() => import('./pages/ExpensesPage').then((m) => ({ default: m.ExpensesPage })));
const FinancePage = lazy(() => import('./pages/FinancePage').then((m) => ({ default: m.FinancePage })));
const StaffRbacPage = lazy(() => import('./pages/StaffRbacPage').then((m) => ({ default: m.StaffRbacPage })));
const AuditLogsPage = lazy(() => import('./pages/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage })));
const SettingsBackupsPage = lazy(() =>
  import('./pages/SettingsBackupsPage').then((m) => ({ default: m.SettingsBackupsPage }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function PermissionRoute({
  permission,
  children,
}: {
  permission: PermissionCode | PermissionCode[];
  children: React.ReactNode;
}) {
  const { can } = useAuth();
  if (!can(permission)) {
    return (
      <div className="py-12">
        <EmptyState
          title="Access Restricted"
          description="Your assigned role does not include permission to view or operate this module."
        />
      </div>
    );
  }
  return <>{children}</>;
}

function AuthenticatedApp() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F9F8] px-4">
        <div className="w-full max-w-sm">
          <LoadingState message="Loading LID Heart Center..." />
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <AppShell>
      <Suspense fallback={<LoadingState message="Loading module..." />}>
        <Routes>
          <Route
            path="/"
            element={
              <PermissionRoute permission={PERMISSIONS.DASHBOARD_VIEW}>
                <DashboardPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/patients"
            element={
              <PermissionRoute permission={PERMISSIONS.PATIENTS_VIEW}>
                <PatientsPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/appointments"
            element={
              <PermissionRoute permission={[PERMISSIONS.APPOINTMENTS_VIEW, PERMISSIONS.VISITS_VIEW]}>
                <AppointmentsPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/orders"
            element={
              <PermissionRoute permission={PERMISSIONS.ORDERS_VIEW}>
                <OrdersPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/billing"
            element={
              <PermissionRoute permission={PERMISSIONS.BILLING_VIEW}>
                <BillingPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/samples"
            element={
              <PermissionRoute permission={PERMISSIONS.SAMPLES_VIEW}>
                <SamplesPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/laboratory"
            element={
              <PermissionRoute permission={PERMISSIONS.LAB_VIEW}>
                <LaboratoryPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/reports"
            element={
              <PermissionRoute permission={[PERMISSIONS.RESULTS_VERIFY, PERMISSIONS.REPORTS_VIEW]}>
                <ReportsPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/catalog"
            element={
              <PermissionRoute permission={PERMISSIONS.CATALOG_VIEW}>
                <CatalogPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/doctors"
            element={
              <PermissionRoute permission={PERMISSIONS.DOCTORS_VIEW}>
                <DoctorsPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/inventory"
            element={
              <PermissionRoute permission={[PERMISSIONS.INVENTORY_VIEW, PERMISSIONS.SUPPLIERS_VIEW]}>
                <InventoryPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/expenses"
            element={
              <PermissionRoute permission={PERMISSIONS.EXPENSES_VIEW}>
                <ExpensesPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/finance"
            element={
              <PermissionRoute permission={PERMISSIONS.FINANCE_VIEW}>
                <FinancePage />
              </PermissionRoute>
            }
          />
          <Route
            path="/staff"
            element={
              <PermissionRoute
                permission={[PERMISSIONS.STAFF_VIEW, PERMISSIONS.ROLES_MANAGE, PERMISSIONS.USERS_MANAGE]}
              >
                <StaffRbacPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/audit"
            element={
              <PermissionRoute permission={PERMISSIONS.AUDIT_VIEW}>
                <AuditLogsPage />
              </PermissionRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <PermissionRoute permission={[PERMISSIONS.SETTINGS_VIEW, PERMISSIONS.BACKUPS_VIEW]}>
                <SettingsBackupsPage />
              </PermissionRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <AuthenticatedApp />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
