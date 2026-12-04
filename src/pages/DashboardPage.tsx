import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Plus } from 'lucide-react';
import { PERMISSIONS } from '../../shared/permissions';
import {
  Button,
  EmptyState,
  ErrorState,
  KpiCard,
  LoadingState,
  PageToolbar,
  StatusBadge,
} from '../components/ui/Primitives';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

interface DashboardData {
  patients: { total_patients: number; today_registrations: number };
  appointments: { today_appointments: number; waiting_visits: number };
  workflow: {
    active_orders: number;
    pending_samples: number;
    in_processing: number;
    pending_results: number;
    pending_verification: number;
    released_reports_today: number;
  };
  inventoryAlerts: { low_stock_count: number; expiring_soon_count: number };
  finance: {
    today_billed: string;
    today_collected: string;
    outstanding_dues: string;
    month_expenses: string;
  } | null;
  charts: {
    dailyPatientTrend: Array<{ day: string; registrations: number }>;
    revenueTrend: Array<{ day: string; billed: string; collected: string }>;
    orderStatusDistribution: Array<{ status: string; count: number }>;
    categoryDistribution: Array<{ category: string; count: number }>;
    paymentDistribution: Array<{ payment_method: string; total: string }>;
  };
  recentOrders: Array<{
    id: string;
    order_number: string;
    priority: string;
    status: string;
    ordered_at: string;
    patient_code: string;
    patient_name: string;
  }>;
}

export function DashboardPage() {
  const { can } = useAuth();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['dashboard'],
    queryFn: async () => (await apiRequest<DashboardData>('/api/v1/analytics/dashboard')).data,
  });

  if (isLoading) return <LoadingState message="Computing operational metrics..." />;
  if (isError) return <ErrorState message={error.message} onRetry={() => refetch()} />;
  if (!data) return null;

  const maxReg = Math.max(1, ...data.charts.dailyPatientTrend.map((d) => d.registrations));
  const maxRev = Math.max(
    1,
    ...data.charts.revenueTrend.map((d) => Math.max(Number(d.billed), Number(d.collected)))
  );

  return (
    <div className="space-y-6">
      {/* Quick Actions */}
      <PageToolbar>
        <p className="text-sm text-[#78847D]">
          Live clinical operations, cardiac diagnostic queues, and financial indicators.
        </p>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {can(PERMISSIONS.PATIENTS_CREATE) && (
            <Link to="/patients?new=1">
              <Button variant="secondary" size="sm">
                <Plus className="h-3.5 w-3.5" />
                Register Patient
              </Button>
            </Link>
          )}
          {can(PERMISSIONS.ORDERS_CREATE) && (
            <Link to="/orders?new=1">
              <Button size="sm">
                <Plus className="h-3.5 w-3.5" />
                New Test Order
              </Button>
            </Link>
          )}
        </div>
      </PageToolbar>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Patients"
          value={data.patients.total_patients}
          subtext={`${data.patients.today_registrations} registered today`}
        />
        <KpiCard
          label="Today's Appointments"
          value={data.appointments.today_appointments}
          subtext={`${data.appointments.waiting_visits} active in queue`}
        />
        <KpiCard
          label="Active Test Orders"
          value={data.workflow.active_orders}
          subtext={`${data.workflow.pending_samples} pending samples`}
          tone="green"
        />
        <KpiCard
          label="Pending Verification"
          value={data.workflow.pending_verification}
          subtext={`${data.workflow.released_reports_today} released today`}
          tone={data.workflow.pending_verification > 0 ? 'red' : 'default'}
        />
      </div>

      {data.finance && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard label="Today's Billed" value={data.finance.today_billed} />
          <KpiCard label="Today's Collected" value={data.finance.today_collected} tone="green" />
          <KpiCard
            label="Total Outstanding Dues"
            value={data.finance.outstanding_dues}
            tone={Number(data.finance.outstanding_dues) > 0 ? 'red' : 'default'}
          />
          <KpiCard label="This Month's Expenses" value={data.finance.month_expenses} />
        </div>
      )}

      {(data.inventoryAlerts.low_stock_count > 0 || data.inventoryAlerts.expiring_soon_count > 0) &&
        can(PERMISSIONS.INVENTORY_VIEW) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F4C4C8] bg-[#FDF2F3] px-5 py-3.5 text-sm text-[#17251F]">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 text-[#D92332] shrink-0" />
              <span>
                Inventory attention: <strong>{data.inventoryAlerts.low_stock_count}</strong> low-stock items and{' '}
                <strong>{data.inventoryAlerts.expiring_soon_count}</strong> batches expiring within 30 days.
              </span>
            </div>
            <Link to="/inventory" className="text-xs font-semibold text-[#D92332] hover:underline flex items-center gap-1">
              Review Inventory <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <div className="dcms-card p-5 flex flex-col justify-between min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#17251F]">14-Day Patient Registrations</h2>
              <p className="text-xs text-[#78847D]">New registered patients per day</p>
            </div>
          </div>
          <div className="h-44 flex items-end gap-1 sm:gap-1.5 pt-4 border-b border-[#E8EDE9] pb-2 min-w-0">
            {data.charts.dailyPatientTrend.map((d) => {
              const pct = Math.round((d.registrations / maxReg) * 100);
              return (
                <div key={d.day} className="flex-1 min-w-0 flex flex-col items-center gap-1 group">
                  <span className="text-[10px] font-mono text-[#78847D] tabular-nums">
                    {d.registrations > 0 ? d.registrations : ''}
                  </span>
                  <div className="w-full bg-[#F7F9F8] rounded-t h-28 flex items-end overflow-hidden">
                    <div
                      className="w-full bg-[#16834B] rounded-t transition-all"
                      style={{ height: `${Math.max(pct, d.registrations > 0 ? 8 : 0)}%` }}
                      title={`${d.day}: ${d.registrations}`}
                    />
                  </div>
                  <span className="text-[10px] font-mono text-[#78847D]">{d.day.slice(8)}</span>
                </div>
              );
            })}
          </div>
        </div>

        {data.finance ? (
          <div className="dcms-card p-5 flex flex-col justify-between min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[#17251F]">14-Day Billed vs. Collected</h2>
                <p className="text-xs text-[#78847D]">Billed invoices compared to actual cash collected</p>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-[#78847D] shrink-0">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#CBD6D0]" /> Billed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#16834B]" /> Collected
                </span>
              </div>
            </div>
            <div className="h-44 flex items-end gap-1 sm:gap-1.5 pt-4 border-b border-[#E8EDE9] pb-2 min-w-0">
              {data.charts.revenueTrend.map((d) => {
                const billedPct = Math.round((Number(d.billed) / maxRev) * 100);
                const collPct = Math.round((Number(d.collected) / maxRev) * 100);
                return (
                  <div key={d.day} className="flex-1 min-w-0 flex flex-col items-center gap-1">
                    <div className="w-full h-28 flex items-end gap-0.5">
                      <div
                        className="flex-1 bg-[#CBD6D0] rounded-t"
                        style={{ height: `${Math.max(billedPct, Number(d.billed) > 0 ? 6 : 0)}%` }}
                        title={`${d.day} Billed: ${d.billed}`}
                      />
                      <div
                        className="flex-1 bg-[#16834B] rounded-t"
                        style={{ height: `${Math.max(collPct, Number(d.collected) > 0 ? 6 : 0)}%` }}
                        title={`${d.day} Collected: ${d.collected}`}
                      />
                    </div>
                    <span className="text-[10px] font-mono text-[#78847D]">{d.day.slice(8)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="dcms-card p-5 flex flex-col justify-between min-w-0">
            <h2 className="text-sm font-semibold text-[#17251F] mb-3">Laboratory Processing Summary</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg border border-[#E8EDE9] p-3">
                <span className="text-xs text-[#78847D]">Samples Pending</span>
                <p className="text-lg font-mono font-semibold text-[#17251F] mt-1 tabular-nums">{data.workflow.pending_samples}</p>
              </div>
              <div className="rounded-lg border border-[#E8EDE9] p-3">
                <span className="text-xs text-[#78847D]">In Processing</span>
                <p className="text-lg font-mono font-semibold text-[#17251F] mt-1 tabular-nums">{data.workflow.in_processing}</p>
              </div>
              <div className="rounded-lg border border-[#E8EDE9] p-3">
                <span className="text-xs text-[#78847D]">Pending Result Entry</span>
                <p className="text-lg font-mono font-semibold text-[#17251F] mt-1 tabular-nums">{data.workflow.pending_results}</p>
              </div>
              <div className="rounded-lg border border-[#E8EDE9] p-3">
                <span className="text-xs text-[#78847D]">Released Reports Today</span>
                <p className="text-lg font-mono font-semibold text-[#16834B] mt-1 tabular-nums">{data.workflow.released_reports_today}</p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Distributions + Recent Orders */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
        <div className="dcms-card p-5 min-w-0">
          <h2 className="text-sm font-semibold text-[#17251F] mb-3">Order Status Breakdown</h2>
          {data.charts.orderStatusDistribution.length === 0 ? (
            <p className="text-xs text-[#78847D] py-6 text-center">No test orders recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {data.charts.orderStatusDistribution.map((row) => (
                <div key={row.status} className="flex items-center justify-between gap-2 text-sm">
                  <StatusBadge status={row.status} />
                  <span className="font-mono font-medium text-[#17251F] tabular-nums">{row.count}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 dcms-card overflow-hidden min-w-0">
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#E8EDE9]">
            <h2 className="text-sm font-semibold text-[#17251F]">Recent Test Orders</h2>
            {can(PERMISSIONS.ORDERS_VIEW) && (
              <Link to="/orders" className="text-xs font-medium text-[#16834B] hover:underline shrink-0">
                View all orders
              </Link>
            )}
          </div>
          {data.recentOrders.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No test orders yet"
                description="Create a test order for a registered patient to begin sample collection and laboratory processing."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="dcms-table">
                <thead>
                  <tr>
                    <th>Order #</th>
                    <th>Patient</th>
                    <th>Priority</th>
                    <th>Status</th>
                    <th className="text-right">Ordered</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="font-mono text-xs font-medium text-[#123C32] whitespace-nowrap">
                        <Link to={`/orders?selected=${o.id}`} className="hover:text-[#16834B] hover:underline">
                          {o.order_number}
                        </Link>
                      </td>
                      <td>
                        <div className="font-medium text-[#17251F]">{o.patient_name}</div>
                        <div className="text-xs font-mono text-[#78847D]">{o.patient_code}</div>
                      </td>
                      <td>
                        <StatusBadge status={o.priority} />
                      </td>
                      <td>
                        <StatusBadge status={o.status} />
                      </td>
                      <td className="text-right font-mono text-xs text-[#78847D] tabular-nums whitespace-nowrap">
                        {new Date(o.ordered_at).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
