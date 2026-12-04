import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { PERMISSIONS } from '../../shared/permissions';
import { Button, ErrorState, Input, KpiCard, LoadingState, PageToolbar } from '../components/ui/Primitives';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

interface FinanceReportData {
  period: { from: string; to: string };
  summary: {
    totalBilled: string;
    totalCollected: string;
    totalRefunds: string;
    netCollectedRevenue: string;
    totalExpenses: string;
    netOperatingBalance: string;
    outstandingDuesAllTime: string;
    definitionNote: string;
  };
  testWiseRevenue: Array<{ code: string; item_name: string; item_type: string; count: number; billed_amount: string }>;
  doctorWiseReferrals: Array<{ doctor_code: string; full_name: string; order_count: number; billed_total: string; net_collected_total: string }>;
  paymentMethods: Array<{ payment_method: string; tx_count: number; total_amount: string }>;
  expensesByCategory: Array<{ category_name: string; count: number; total_amount: string }>;
}

export function FinancePage() {
  const { can } = useAuth();
  const today = new Date().toISOString().slice(0, 10);
  const thirtyDaysAgo = new Date(Date.now() - 29 * 86400 * 1000).toISOString().slice(0, 10);

  const [from, setFrom] = useState(thirtyDaysAgo);
  const [to, setTo] = useState(today);

  const reportQuery = useQuery({
    queryKey: ['finance-report', from, to],
    queryFn: async () =>
      (await apiRequest<FinanceReportData>(`/api/v1/analytics/finance/report?from=${from}&to=${to}`)).data,
  });

  return (
    <div className="space-y-6">
      <PageToolbar>
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-full sm:w-40" aria-label="Start date" />
          <span className="text-xs text-[#78847D] shrink-0">to</span>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-full sm:w-40" aria-label="End date" />
        </div>

        {can(PERMISSIONS.FINANCE_EXPORT) && (
          <div className="flex flex-wrap items-center gap-2">
            <a href={`/api/v1/analytics/finance/export?from=${from}&to=${to}&format=csv`}>
              <Button variant="secondary" size="sm">
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </Button>
            </a>
            <a href={`/api/v1/analytics/finance/export?from=${from}&to=${to}&format=xlsx`}>
              <Button size="sm">
                <Download className="h-3.5 w-3.5" />
                Export Excel (.xlsx)
              </Button>
            </a>
          </div>
        )}
      </PageToolbar>

      {reportQuery.isLoading ? (
        <LoadingState message="Calculating financial report..." />
      ) : reportQuery.isError ? (
        <ErrorState message={reportQuery.error.message} />
      ) : reportQuery.data ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <KpiCard label="Total Billed (Invoices)" value={reportQuery.data.summary.totalBilled} />
            <KpiCard label="Total Collected (Cash/Payments)" value={reportQuery.data.summary.totalCollected} tone="green" />
            <KpiCard label="Outstanding Dues (All Active)" value={reportQuery.data.summary.outstandingDuesAllTime} tone="red" />
            <KpiCard label="Refunds Issued" value={reportQuery.data.summary.totalRefunds} tone="red" />
            <KpiCard label="Total Expenses" value={reportQuery.data.summary.totalExpenses} />
            <KpiCard
              label="Net Operating Balance"
              value={reportQuery.data.summary.netOperatingBalance}
              subtext={`Net Collected (${reportQuery.data.summary.netCollectedRevenue}) − Expenses`}
              tone="green"
            />
          </div>

          <p className="dcms-card px-4 py-2.5 text-xs text-[#78847D] leading-relaxed">
            {reportQuery.data.summary.definitionNote}
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            <div className="dcms-card overflow-hidden flex flex-col">
              <div className="px-4 py-3 border-b border-[#E8EDE9] bg-[#F7F9F8]">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-[#78847D]">Test & Package Revenue (Billed)</h2>
              </div>
              <div className="overflow-x-auto flex-1">
                <table className="dcms-table dcms-table--compact text-xs">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th className="text-right">Count</th>
                      <th className="text-right">Billed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportQuery.data.testWiseRevenue.length === 0 ? (
                      <tr><td colSpan={3} className="px-4 py-6 text-center text-[#78847D]">No data in range</td></tr>
                    ) : (
                      reportQuery.data.testWiseRevenue.map((r, i) => (
                        <tr key={i}>
                          <td className="font-medium text-[#17251F]">{r.code} · {r.item_name}</td>
                          <td className="text-right font-mono tabular-nums text-[#78847D] whitespace-nowrap">{r.count}</td>
                          <td className="text-right font-mono tabular-nums text-[#17251F] whitespace-nowrap">{r.billed_amount}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="dcms-card overflow-hidden flex flex-col">
              <div className="px-4 py-3 border-b border-[#E8EDE9] bg-[#F7F9F8]">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-[#78847D]">Doctor / Referrer Breakdown</h2>
              </div>
              <div className="overflow-x-auto flex-1">
                <table className="dcms-table dcms-table--compact text-xs">
                  <thead>
                    <tr>
                      <th>Doctor</th>
                      <th className="text-right">Orders</th>
                      <th className="text-right">Billed</th>
                      <th className="text-right">Net Collected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportQuery.data.doctorWiseReferrals.length === 0 ? (
                      <tr><td colSpan={4} className="px-4 py-6 text-center text-[#78847D]">No referred orders in range</td></tr>
                    ) : (
                      reportQuery.data.doctorWiseReferrals.map((d) => (
                        <tr key={d.doctor_code}>
                          <td className="font-medium text-[#17251F]">{d.full_name}</td>
                          <td className="text-right font-mono tabular-nums text-[#78847D] whitespace-nowrap">{d.order_count}</td>
                          <td className="text-right font-mono tabular-nums text-[#17251F] whitespace-nowrap">{d.billed_total}</td>
                          <td className="text-right font-mono tabular-nums text-[#16834B] font-medium whitespace-nowrap">{d.net_collected_total}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="dcms-card overflow-hidden flex flex-col">
              <div className="px-4 py-3 border-b border-[#E8EDE9] bg-[#F7F9F8]">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-[#78847D]">Payment Method Collections</h2>
              </div>
              <div className="overflow-x-auto flex-1">
                <table className="dcms-table dcms-table--compact text-xs">
                  <thead>
                    <tr>
                      <th>Method</th>
                      <th className="text-right">Transactions</th>
                      <th className="text-right">Collected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportQuery.data.paymentMethods.length === 0 ? (
                      <tr><td colSpan={3} className="px-4 py-6 text-center text-[#78847D]">No payments in range</td></tr>
                    ) : (
                      reportQuery.data.paymentMethods.map((pm) => (
                        <tr key={pm.payment_method}>
                          <td className="font-medium text-[#17251F]">{pm.payment_method}</td>
                          <td className="text-right font-mono text-[#78847D] tabular-nums whitespace-nowrap">{pm.tx_count} tx</td>
                          <td className="text-right font-mono font-semibold text-[#17251F] tabular-nums whitespace-nowrap">{pm.total_amount}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="dcms-card overflow-hidden flex flex-col">
              <div className="px-4 py-3 border-b border-[#E8EDE9] bg-[#F7F9F8]">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-[#78847D]">Expenses by Category</h2>
              </div>
              <div className="overflow-x-auto flex-1">
                <table className="dcms-table dcms-table--compact text-xs">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th className="text-right">Entries</th>
                      <th className="text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportQuery.data.expensesByCategory.length === 0 ? (
                      <tr><td colSpan={3} className="px-4 py-6 text-center text-[#78847D]">No expenses in range</td></tr>
                    ) : (
                      reportQuery.data.expensesByCategory.map((ec) => (
                        <tr key={ec.category_name}>
                          <td className="font-medium text-[#17251F]">{ec.category_name}</td>
                          <td className="text-right font-mono text-[#78847D] tabular-nums whitespace-nowrap">{ec.count} entries</td>
                          <td className="text-right font-mono font-semibold text-[#17251F] tabular-nums whitespace-nowrap">{ec.total_amount}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
