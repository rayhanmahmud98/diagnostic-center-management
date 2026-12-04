import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileCheck2, Printer, Send, ShieldAlert, XCircle } from 'lucide-react';
import { BRAND_IDENTITY } from '../../shared/brand';
import { PERMISSIONS } from '../../shared/permissions';
import {
  ActionCell,
  Button,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Modal,
  PageToolbar,
  Select,
  StatusBadge,
  TabGroup,
  TableContainer,
  Textarea,
} from '../components/ui/Primitives';
import { useToast } from '../components/ui/ToastContext';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

interface VerificationRow {
  id: string;
  order_id: string;
  order_number: string;
  priority: string;
  order_status: string;
  patient_code: string;
  patient_name: string;
  test_code: string;
  test_name_snapshot: string;
  result_type: string;
  numeric_value: string | null;
  text_value: string | null;
  unit_snapshot: string | null;
  ref_range_snapshot: string | null;
  flag: string;
  is_critical: boolean;
  status: string;
  version: number;
  entered_by_username: string | null;
}

interface ReportSummaryRow {
  id: string;
  report_number: string;
  order_id: string;
  order_number: string;
  patient_code: string;
  patient_name: string;
  version: number;
  is_amended: boolean;
  amendment_reason: string | null;
  status: string;
  approved_at: string | null;
  released_at: string | null;
  delivery_count: number;
}

interface ReportDetail {
  report: {
    id: string;
    report_number: string;
    version: number;
    is_amended: boolean;
    amendment_reason: string | null;
    status: string;
    approved_at: string | null;
    released_at: string | null;
    snapshot_payload: {
      center: Record<string, string>;
      reportNumber: string;
      version: number;
      isAmended: boolean;
      amendmentReason: string | null;
      generatedAt: string;
      approvedBy: string;
      order: { orderNumber: string; orderedAt: string };
      patient: { patientCode: string; fullName: string; gender: string; ageYears: number | null; phone: string };
      doctor: { full_name: string; license_number: string | null; specialization: string | null } | null;
      items: Array<{
        testCode: string;
        testName: string;
        category: string;
        specimenType: string;
        value: string | null;
        unit: string | null;
        referenceRange: string | null;
        flag: string;
        isCritical: boolean;
        remarks: string | null;
        verifiedBy: string | null;
      }>;
    };
  };
  deliveries: Array<{
    id: string;
    delivery_method: string;
    status: string;
    recipient_info: string | null;
    notes: string | null;
    recorded_by_username: string | null;
    delivered_at: string;
  }>;
  amendments: Array<{
    id: number;
    test_name: string;
    version_from: number;
    version_to: number;
    previous_value: string | null;
    new_value: string | null;
    reason: string;
    amended_by_username: string | null;
    amended_at: string;
  }>;
}

export function ReportsPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const [tab, setTab] = useState<'verification' | 'reports'>(
    searchParams.get('reportId') ? 'reports' : can(PERMISSIONS.RESULTS_VERIFY) ? 'verification' : 'reports'
  );
  const [selectedReportId, setSelectedReportId] = useState<string | null>(searchParams.get('reportId'));

  const [rejectTarget, setRejectTarget] = useState<VerificationRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [amendTarget, setAmendTarget] = useState<VerificationRow | null>(null);
  const [amendVal, setAmendVal] = useState('');
  const [amendReason, setAmendReason] = useState('');

  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [deliveryMethod, setDeliveryMethod] = useState('printed');
  const [deliveryStatus, setDeliveryStatus] = useState('confirmed');
  const [deliveryRecipient, setDeliveryRecipient] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');

  const verificationQuery = useQuery({
    queryKey: ['verification-queue'],
    queryFn: async () => (await apiRequest<VerificationRow[]>('/api/v1/results/verification-queue')).data,
    enabled: can([PERMISSIONS.RESULTS_VERIFY, PERMISSIONS.RESULTS_VIEW]),
  });

  const reportsQuery = useQuery({
    queryKey: ['reports-list'],
    queryFn: async () => (await apiRequest<ReportSummaryRow[]>('/api/v1/results/reports')).data,
    enabled: can(PERMISSIONS.REPORTS_VIEW),
  });

  const reportDetailQuery = useQuery({
    queryKey: ['report-detail', selectedReportId],
    queryFn: async () => (await apiRequest<ReportDetail>(`/api/v1/results/reports/${selectedReportId}`)).data,
    enabled: Boolean(selectedReportId),
  });

  const verifyMutation = useMutation({
    mutationFn: ({ resultId, decision, rejectionReason }: { resultId: string; decision: 'verify' | 'reject'; rejectionReason?: string }) =>
      apiRequest(`/api/v1/results/${resultId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ decision, rejectionReason }),
      }),
    onSuccess: (_, vars) => {
      notify('success', vars.decision === 'verify' ? 'Result verified.' : 'Result rejected back to laboratory.');
      setRejectTarget(null);
      setRejectReason('');
      queryClient.invalidateQueries({ queryKey: ['verification-queue'] });
      queryClient.invalidateQueries({ queryKey: ['lab-queue'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Verification failed.'),
  });

  const approveReportMutation = useMutation({
    mutationFn: (orderId: string) =>
      apiRequest(`/api/v1/results/reports/orders/${orderId}/approve`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      notify('success', 'Diagnostic report version approved and frozen.');
      queryClient.invalidateQueries({ queryKey: ['reports-list'] });
      queryClient.invalidateQueries({ queryKey: ['verification-queue'] });
      setTab('reports');
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to approve report.'),
  });

  const releaseReportMutation = useMutation({
    mutationFn: (reportId: string) =>
      apiRequest(`/api/v1/results/reports/${reportId}/release`, { method: 'POST' }),
    onSuccess: () => {
      notify('success', 'Report released.');
      queryClient.invalidateQueries({ queryKey: ['reports-list'] });
      queryClient.invalidateQueries({ queryKey: ['report-detail', selectedReportId] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Release failed.'),
  });

  const amendMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/results/${amendTarget!.id}/amend`, {
        method: 'POST',
        body: JSON.stringify({
          numericValue: amendTarget!.result_type === 'numeric' ? Number(amendVal) : null,
          textValue: amendTarget!.result_type !== 'numeric' ? amendVal : null,
          reason: amendReason,
        }),
      }),
    onSuccess: () => {
      notify('success', 'Result amended with audit record. Re-verify and approve new report version.');
      setAmendTarget(null);
      setAmendReason('');
      queryClient.invalidateQueries({ queryKey: ['verification-queue'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Amendment failed.'),
  });

  const deliveryMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/results/reports/${selectedReportId}/deliveries`, {
        method: 'POST',
        body: JSON.stringify({
          deliveryMethod,
          status: deliveryStatus,
          recipientInfo: deliveryRecipient,
          notes: deliveryNotes,
        }),
      }),
    onSuccess: () => {
      notify('success', 'Report delivery event recorded.');
      setDeliveryOpen(false);
      setDeliveryRecipient('');
      setDeliveryNotes('');
      queryClient.invalidateQueries({ queryKey: ['report-detail', selectedReportId] });
      queryClient.invalidateQueries({ queryKey: ['reports-list'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Failed to record delivery.'),
  });

  // Group verified orders ready for report approval
  const verifiedOrderIds = Array.from(
    new Set(
      (verificationQuery.data || [])
        .filter((r) => r.status === 'verified')
        .map((r) => r.order_id)
    )
  );

  return (
    <div className="space-y-5">
      <PageToolbar>
        <TabGroup
          tabs={[
            { id: 'verification', label: 'Result Verification Queue' },
            { id: 'reports', label: 'Generated Reports & Delivery' },
          ]}
          value={tab}
          onChange={setTab}
        />

        {tab === 'verification' && can(PERMISSIONS.REPORTS_APPROVE) && verifiedOrderIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {verifiedOrderIds.slice(0, 3).map((oid) => {
              const sampleRow = verificationQuery.data!.find((r) => r.order_id === oid);
              return (
                <Button
                  key={oid}
                  size="sm"
                  onClick={() => approveReportMutation.mutate(oid)}
                  loading={approveReportMutation.isPending}
                >
                  <FileCheck2 className="h-3.5 w-3.5" />
                  Approve Report ({sampleRow?.order_number})
                </Button>
              );
            })}
          </div>
        )}
      </PageToolbar>

      {tab === 'verification' ? (
        verificationQuery.isLoading ? (
          <LoadingState message="Loading results awaiting verification..." />
        ) : verificationQuery.isError ? (
          <ErrorState message={verificationQuery.error.message} />
        ) : (verificationQuery.data?.length || 0) === 0 ? (
          <EmptyState
            title="No submitted results"
            description="Results submitted from the laboratory work queue will appear here for clinical verification."
          />
        ) : (
          <TableContainer>
            <table className="dcms-table">
              <thead>
                <tr>
                  <th>Order / Patient</th>
                  <th>Test</th>
                  <th>Result</th>
                  <th>Ref Range</th>
                  <th>Flag / State</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {verificationQuery.data!.map((r) => (
                  <tr key={r.id} className={r.is_critical ? 'bg-[#FDF2F3]' : undefined}>
                    <td className="whitespace-nowrap">
                      <div className="font-mono text-xs font-medium text-[#123C32]">{r.order_number}</div>
                      <div className="text-xs text-[#78847D]">{r.patient_name}</div>
                    </td>
                    <td>
                      <div className="font-medium text-[#17251F]">{r.test_name_snapshot}</div>
                      <div className="text-xs text-[#78847D]">v{r.version} · By {r.entered_by_username || 'Tech'}</div>
                    </td>
                    <td className="font-mono font-semibold text-[#17251F] tabular-nums whitespace-nowrap">
                      {r.result_type === 'numeric' ? r.numeric_value : r.text_value} {r.unit_snapshot || ''}
                    </td>
                    <td className="font-mono text-xs text-[#78847D] whitespace-nowrap">{r.ref_range_snapshot || '—'}</td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={r.flag} />
                        <StatusBadge status={r.status} />
                      </div>
                    </td>
                    <td className="text-right">
                      <ActionCell>
                        {['submitted', 'amended'].includes(r.status) && can(PERMISSIONS.RESULTS_VERIFY) && (
                          <>
                            <Button
                              size="sm"
                              onClick={() => verifyMutation.mutate({ resultId: r.id, decision: 'verify' })}
                              loading={verifyMutation.isPending}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Verify
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-[#D92332] hover:bg-[#FDF2F3] hover:text-[#D92332]"
                              onClick={() => setRejectTarget(r)}
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </Button>
                          </>
                        )}
                        {['verified', 'approved'].includes(r.status) && can(PERMISSIONS.RESULTS_AMEND) && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setAmendTarget(r);
                              setAmendVal(r.result_type === 'numeric' ? r.numeric_value || '' : r.text_value || '');
                            }}
                          >
                            <ShieldAlert className="h-3.5 w-3.5" />
                            Amend
                          </Button>
                        )}
                      </ActionCell>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableContainer>
        )
      ) : reportsQuery.isLoading ? (
        <LoadingState message="Loading diagnostic reports..." />
      ) : reportsQuery.isError ? (
        <ErrorState message={reportsQuery.error.message} />
      ) : (reportsQuery.data?.length || 0) === 0 ? (
        <EmptyState
          title="No reports generated yet"
          description="Verify all tests in an order and click Approve Report to generate an immutable report version."
        />
      ) : (
        <TableContainer>
          <table className="dcms-table">
            <thead>
              <tr>
                <th>Report #</th>
                <th>Patient / Order</th>
                <th>Version</th>
                <th>Status</th>
                <th>Deliveries</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {reportsQuery.data!.map((rep) => (
                <tr key={rep.id}>
                  <td className="font-mono text-xs font-semibold text-[#123C32] whitespace-nowrap">{rep.report_number}</td>
                  <td>
                    <div className="font-medium text-[#17251F]">{rep.patient_name}</div>
                    <div className="text-xs font-mono text-[#78847D]">{rep.patient_code} · {rep.order_number}</div>
                  </td>
                  <td className="font-mono text-xs whitespace-nowrap">
                    v{rep.version} {rep.is_amended ? '· Amended' : ''}
                  </td>
                  <td><StatusBadge status={rep.status} /></td>
                  <td className="font-mono text-xs text-[#78847D] whitespace-nowrap">{rep.delivery_count} logged</td>
                  <td className="text-right">
                    <ActionCell>
                      <Button size="sm" variant="secondary" onClick={() => setSelectedReportId(rep.id)}>
                        Preview / Print
                      </Button>
                      {rep.status === 'approved' && can(PERMISSIONS.REPORTS_RELEASE) && (
                        <Button size="sm" onClick={() => releaseReportMutation.mutate(rep.id)}>
                          Release
                        </Button>
                      )}
                    </ActionCell>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableContainer>
      )}

      {/* Printable Clinical Report Modal */}
      <Modal
        open={Boolean(selectedReportId)}
        onClose={() => setSelectedReportId(null)}
        title={
          reportDetailQuery.data
            ? `Diagnostic Report ${reportDetailQuery.data.report.report_number} (v${reportDetailQuery.data.report.version})`
            : 'Diagnostic Report'
        }
        maxWidth="max-w-4xl"
      >
        {reportDetailQuery.isLoading ? (
          <LoadingState message="Rendering report snapshot..." />
        ) : reportDetailQuery.data ? (
          <div className="space-y-6">
            <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[#E8EDE9] pb-3">
              <div className="flex items-center gap-2">
                <StatusBadge status={reportDetailQuery.data.report.status} />
                {reportDetailQuery.data.report.is_amended && <StatusBadge status="amended" label="Amended Report" />}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {reportDetailQuery.data.report.status === 'approved' && can(PERMISSIONS.REPORTS_RELEASE) && (
                  <Button size="sm" onClick={() => releaseReportMutation.mutate(reportDetailQuery.data!.report.id)}>
                    Release Report
                  </Button>
                )}
                {['released', 'superseded'].includes(reportDetailQuery.data.report.status) &&
                  can(PERMISSIONS.REPORTS_DELIVER) && (
                    <Button size="sm" variant="secondary" onClick={() => setDeliveryOpen(true)}>
                      <Send className="h-3.5 w-3.5" />
                      Record Delivery
                    </Button>
                  )}
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" />
                  Print / Save PDF
                </Button>
              </div>
            </div>

            {/* Medical Report Document Layout */}
            <div className="print-container rounded-lg border border-[#D5DFD9] bg-white p-4 sm:p-6 space-y-5 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#123C32] pb-4">
                <div className="flex items-start gap-4 min-w-0">
                  <img
                    src={BRAND_IDENTITY.logoFullPath}
                    alt={BRAND_IDENTITY.businessName}
                    className="h-14 w-auto object-contain shrink-0"
                  />
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-[#123C32]">
                      {String(reportDetailQuery.data.report.snapshot_payload.center.center_name || BRAND_IDENTITY.businessName)}
                    </h2>
                    <p className="text-xs text-[#78847D]">
                      {String(reportDetailQuery.data.report.snapshot_payload.center.center_tagline || BRAND_IDENTITY.businessType)}
                    </p>
                    <p className="text-xs text-[#78847D] mt-1">
                      {String(reportDetailQuery.data.report.snapshot_payload.center.center_address || BRAND_IDENTITY.address)} ·{' '}
                      {String(reportDetailQuery.data.report.snapshot_payload.center.center_phone || BRAND_IDENTITY.phone)}
                    </p>
                  </div>
                </div>
                <div className="text-left sm:text-right font-mono text-xs">
                  <p className="font-bold text-[#17251F]">
                    {reportDetailQuery.data.report.report_number} · v{reportDetailQuery.data.report.version}
                  </p>
                  <p className="text-[#78847D]">
                    Order: {reportDetailQuery.data.report.snapshot_payload.order.orderNumber}
                  </p>
                  <p className="text-[#78847D]">
                    Generated: {new Date(reportDetailQuery.data.report.snapshot_payload.generatedAt).toLocaleString()}
                  </p>
                </div>
              </div>

              {reportDetailQuery.data.report.is_amended && (
                <div className="rounded border border-[#F4C4C8] bg-[#FDF2F3] px-3 py-2 text-xs text-[#D92332]">
                  <strong>AMENDED REPORT (Version {reportDetailQuery.data.report.version}):</strong>{' '}
                  {reportDetailQuery.data.report.amendment_reason}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 rounded-lg border border-[#E8EDE9] bg-[#F7F9F8] p-4 text-xs">
                <div className="min-w-0">
                  <span className="text-[#78847D]">Patient Name</span>
                  <p className="font-semibold text-[#17251F] mt-0.5">{reportDetailQuery.data.report.snapshot_payload.patient.fullName}</p>
                </div>
                <div className="min-w-0">
                  <span className="text-[#78847D]">Patient ID</span>
                  <p className="font-mono font-medium text-[#17251F] mt-0.5">{reportDetailQuery.data.report.snapshot_payload.patient.patientCode}</p>
                </div>
                <div className="min-w-0">
                  <span className="text-[#78847D]">Gender / Age</span>
                  <p className="capitalize text-[#17251F] mt-0.5">
                    {reportDetailQuery.data.report.snapshot_payload.patient.gender} ·{' '}
                    {reportDetailQuery.data.report.snapshot_payload.patient.ageYears ?? 'N/A'} yrs
                  </p>
                </div>
                <div className="min-w-0">
                  <span className="text-[#78847D]">Referred By</span>
                  <p className="text-[#17251F] mt-0.5">{reportDetailQuery.data.report.snapshot_payload.doctor?.full_name || 'Self'}</p>
                </div>
              </div>

              <div className="border border-[#E8EDE9] rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="dcms-table dcms-table--compact">
                    <thead className="bg-[#EAF4EE] text-[#123C32]">
                      <tr>
                        <th>Investigation</th>
                        <th>Result</th>
                        <th>Unit</th>
                        <th>Reference Range</th>
                        <th>Flag</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportDetailQuery.data.report.snapshot_payload.items.map((item, idx) => (
                        <tr key={idx}>
                          <td>
                            <div className="font-semibold text-[#17251F]">{item.testName}</div>
                            <div className="text-[11px] text-[#78847D]">{item.category} · {item.specimenType}</div>
                            {item.remarks && <div className="text-[11px] text-[#78847D] mt-0.5">Note: {item.remarks}</div>}
                          </td>
                          <td className="font-mono font-bold text-[#17251F] whitespace-nowrap">{item.value ?? '—'}</td>
                          <td className="font-mono text-[#78847D] whitespace-nowrap">{item.unit || '—'}</td>
                          <td className="font-mono text-[#78847D]">{item.referenceRange || '—'}</td>
                          <td><StatusBadge status={item.flag} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="pt-4 border-t border-[#E8EDE9] flex flex-wrap items-end justify-between gap-4 text-xs">
                <div className="space-y-1 max-w-md text-[#78847D]">
                  <p>
                    {String(reportDetailQuery.data.report.snapshot_payload.center.report_footer_note || BRAND_IDENTITY.reportFooterNote)}
                  </p>
                  <p className="font-mono text-[11px] text-[#123C32]">
                    {BRAND_IDENTITY.websiteLabel} · {BRAND_IDENTITY.phone}
                  </p>
                </div>
                <div className="text-right">
                  <div className="border-t border-[#78847D] pt-1 px-4 font-semibold text-[#17251F]">
                    {reportDetailQuery.data.report.snapshot_payload.approvedBy}
                  </div>
                  <p className="text-[11px] text-[#78847D]">Authorized Signatory / Report Approver</p>
                </div>
              </div>
            </div>

            {/* Delivery & Amendment History (no-print) */}
            <div className="no-print grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <h3 className="font-semibold uppercase text-[#78847D] mb-2">Delivery History</h3>
                {reportDetailQuery.data.deliveries.length === 0 ? (
                  <p className="text-[#78847D]">No delivery records logged yet.</p>
                ) : (
                  <div className="border border-[#E8EDE9] rounded-lg divide-y divide-[#E8EDE9]">
                    {reportDetailQuery.data.deliveries.map((d) => (
                      <div key={d.id} className="px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-medium capitalize text-[#17251F]">{d.delivery_method.replace('_', ' ')}</span>
                          {d.recipient_info && <span className="text-[#78847D] ml-1">({d.recipient_info})</span>}
                        </div>
                        <StatusBadge status={d.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="font-semibold uppercase text-[#78847D] mb-2">Amendment Audit Trail</h3>
                {reportDetailQuery.data.amendments.length === 0 ? (
                  <p className="text-[#78847D]">No amendments recorded.</p>
                ) : (
                  <div className="border border-[#E8EDE9] rounded-lg divide-y divide-[#E8EDE9]">
                    {reportDetailQuery.data.amendments.map((a) => (
                      <div key={a.id} className="px-3 py-2">
                        <div className="font-medium text-[#17251F]">
                          {a.test_name}: {a.previous_value} → {a.new_value}
                        </div>
                        <div className="text-[#78847D]">Reason: {a.reason} · By {a.amended_by_username}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Reject Result Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Submitted Result"
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            verifyMutation.mutate({ resultId: rejectTarget!.id, decision: 'reject', rejectionReason: rejectReason });
          }}
          className="space-y-4"
        >
          <FormField label="Reason for Rejection" required>
            <Textarea rows={3} required minLength={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button type="submit" variant="danger" loading={verifyMutation.isPending}>Return to Lab</Button>
          </div>
        </form>
      </Modal>

      {/* Amend Result Modal */}
      <Modal
        open={Boolean(amendTarget)}
        onClose={() => setAmendTarget(null)}
        title={`Amend Result · ${amendTarget?.test_name_snapshot || ''}`}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            amendMutation.mutate();
          }}
          className="space-y-4"
        >
          <FormField label="Corrected Result Value" required>
            <Input
              type={amendTarget?.result_type === 'numeric' ? 'number' : 'text'}
              step="any"
              required
              value={amendVal}
              onChange={(e) => setAmendVal(e.target.value)}
            />
          </FormField>
          <FormField label="Amendment Reason" required>
            <Textarea rows={3} required minLength={5} value={amendReason} onChange={(e) => setAmendReason(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAmendTarget(null)}>Cancel</Button>
            <Button type="submit" loading={amendMutation.isPending}>Record Amendment</Button>
          </div>
        </form>
      </Modal>

      {/* Record Delivery Modal */}
      <Modal open={deliveryOpen} onClose={() => setDeliveryOpen(false)} title="Record Report Delivery" maxWidth="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            deliveryMutation.mutate();
          }}
          className="space-y-4"
        >
          <FormField label="Delivery Method" required>
            <Select value={deliveryMethod} onChange={(e) => setDeliveryMethod(e.target.value)}>
              <option value="printed">Printed Copy</option>
              <option value="downloaded">Downloaded PDF</option>
              <option value="email">Email</option>
              <option value="patient_portal">Patient Portal</option>
              <option value="hand_delivered">Hand Delivered</option>
              <option value="other">Other</option>
            </Select>
          </FormField>
          <FormField label="Delivery Status" required>
            <Select value={deliveryStatus} onChange={(e) => setDeliveryStatus(e.target.value)}>
              <option value="confirmed">Confirmed</option>
              <option value="attempted">Attempted</option>
              <option value="failed">Failed</option>
            </Select>
          </FormField>
          <FormField label="Recipient / Contact">
            <Input value={deliveryRecipient} onChange={(e) => setDeliveryRecipient(e.target.value)} placeholder="e.g. Patient / Email address" />
          </FormField>
          <FormField label="Notes">
            <Textarea rows={2} value={deliveryNotes} onChange={(e) => setDeliveryNotes(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeliveryOpen(false)}>Cancel</Button>
            <Button type="submit" loading={deliveryMutation.isPending}>Save Delivery Record</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
