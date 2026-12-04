import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Plus, XCircle } from 'lucide-react';
import { calculateInvoiceTotals } from '../../shared/finance';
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
  PaginationControls,
  SearchBar,
  Select,
  StatusBadge,
  TableContainer,
  Textarea,
} from '../components/ui/Primitives';
import { useToast } from '../components/ui/ToastContext';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

interface OrderRow {
  id: string;
  order_number: string;
  patient_code: string;
  patient_name: string;
  doctor_name: string | null;
  priority: string;
  status: string;
  ordered_at: string;
  invoice_id: string | null;
  invoice_number: string | null;
  total_amount: string | null;
  due_amount: string | null;
  payment_status: string | null;
  item_count: number;
}

interface OrderDetail {
  order: {
    id: string;
    order_number: string;
    patient_code: string;
    patient_name: string;
    doctor_name: string | null;
    priority: string;
    status: string;
    clinical_notes: string | null;
    ordered_at: string;
  };
  items: Array<{
    id: string;
    test_code: string;
    test_name_snapshot: string;
    specimen_type_snapshot: string;
    unit_price: string;
    workflow_status: string;
    assigned_technician_name: string | null;
    result_status: string | null;
    numeric_value: string | null;
    text_value: string | null;
    unit: string | null;
    result_flag: string | null;
  }>;
  samples: Array<{ id: string; sample_code: string; specimen_type: string; status: string }>;
  invoice: { id: string; invoice_number: string; total_amount: string; paid_amount: string; due_amount: string; payment_status: string } | null;
  history: Array<{ id: number; from_status: string | null; to_status: string; reason: string | null; is_override: boolean; changed_by_username: string | null; changed_at: string }>;
  reports: Array<{ id: string; report_number: string; version: number; status: string }>;
}

export function OrdersPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('selected'));
  const [cancelOrderId, setCancelOrderId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Order creation form state
  const [patientId, setPatientId] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [priority, setPriority] = useState<'routine' | 'urgent' | 'stat'>('routine');
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([]);
  const [selectedPackageIds, setSelectedPackageIds] = useState<string[]>([]);
  const [discountAmount, setDiscountAmount] = useState('0');
  const [discountReason, setDiscountReason] = useState('');
  const [additionalCharges, setAdditionalCharges] = useState('0');
  const [clinicalNotes, setClinicalNotes] = useState('');

  useEffect(() => {
    if (searchParams.get('new') === '1' && can(PERMISSIONS.ORDERS_CREATE)) {
      setCreateOpen(true);
    }
  }, [searchParams, can]);

  const ordersQuery = useQuery({
    queryKey: ['orders', page, search, statusFilter],
    queryFn: async () =>
      apiRequest<OrderRow[]>(
        `/api/v1/orders?page=${page}&pageSize=20&search=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}`
      ),
  });

  const detailQuery = useQuery({
    queryKey: ['order-detail', selectedId],
    queryFn: async () => (await apiRequest<OrderDetail>(`/api/v1/orders/${selectedId}`)).data,
    enabled: Boolean(selectedId),
  });

  const patientsQuery = useQuery({
    queryKey: ['patients-order-select'],
    queryFn: async () => (await apiRequest<Array<{ id: string; patient_code: string; full_name: string }>>('/api/v1/patients?pageSize=100')).data,
    enabled: createOpen,
  });

  const doctorsQuery = useQuery({
    queryKey: ['doctors-order-select'],
    queryFn: async () => (await apiRequest<Array<{ id: string; full_name: string }>>('/api/v1/doctors?activeOnly=true&pageSize=100')).data,
    enabled: createOpen,
  });

  const testsQuery = useQuery({
    queryKey: ['tests-order-select'],
    queryFn: async () => (await apiRequest<Array<{ id: string; test_code: string; name: string; specimen_type: string; price: string }>>('/api/v1/catalog/tests?activeOnly=true')).data,
    enabled: createOpen,
  });

  const packagesQuery = useQuery({
    queryKey: ['packages-order-select'],
    queryFn: async () => (await apiRequest<Array<{ id: string; package_code: string; name: string; package_price: string }>>('/api/v1/catalog/packages?activeOnly=true')).data,
    enabled: createOpen,
  });

  const previewTotals = useMemo(() => {
    const tests = (testsQuery.data || []).filter((t) => selectedTestIds.includes(t.id));
    const pkgs = (packagesQuery.data || []).filter((p) => selectedPackageIds.includes(p.id));
    const lines = [
      ...tests.map((t) => ({ unitPrice: t.price, quantity: 1 })),
      ...pkgs.map((p) => ({ unitPrice: p.package_price, quantity: 1 })),
    ];
    try {
      return calculateInvoiceTotals({
        items: lines,
        discountAmount: Number(discountAmount || 0),
        additionalCharges: Number(additionalCharges || 0),
      });
    } catch {
      return null;
    }
  }, [testsQuery.data, packagesQuery.data, selectedTestIds, selectedPackageIds, discountAmount, additionalCharges]);

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/orders', {
        method: 'POST',
        body: JSON.stringify({
          patientId,
          doctorId: doctorId || null,
          priority,
          testIds: selectedTestIds,
          packageIds: selectedPackageIds,
          discountAmount: Number(discountAmount || 0),
          discountReason,
          additionalCharges: Number(additionalCharges || 0),
          clinicalNotes,
        }),
      }),
    onSuccess: () => {
      notify('success', 'Test order, specimen samples, and invoice created.');
      setCreateOpen(false);
      setSelectedTestIds([]);
      setSelectedPackageIds([]);
      setDiscountAmount('0');
      setAdditionalCharges('0');
      setClinicalNotes('');
      if (searchParams.has('new')) {
        searchParams.delete('new');
        setSearchParams(searchParams);
      }
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to create test order.'),
  });

  const cancelMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/orders/${cancelOrderId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason }),
      }),
    onSuccess: () => {
      notify('success', 'Test order cancelled.');
      setCancelOrderId(null);
      setCancelReason('');
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['order-detail'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to cancel order.'),
  });

  const toggleId = (list: string[], setList: (v: string[]) => void, id: string) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const rows = ordersQuery.data?.data || [];
  const meta = ordersQuery.data?.meta;

  return (
    <div className="space-y-5">
      <PageToolbar>
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 flex-1 min-w-0">
          <SearchBar
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search order #, patient ID, or name..."
          />
          <Select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-full sm:w-48"
            aria-label="Filter by order status"
          >
            <option value="">All Order Statuses</option>
            <option value="ordered">Ordered</option>
            <option value="sample_collected">Sample Collected</option>
            <option value="in_lab">In Lab</option>
            <option value="processing">Processing</option>
            <option value="result_entered">Result Entered</option>
            <option value="verified">Verified</option>
            <option value="approved">Approved</option>
            <option value="released">Released</option>
            <option value="cancelled">Cancelled</option>
          </Select>
        </div>

        {can(PERMISSIONS.ORDERS_CREATE) && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Create Test Order
          </Button>
        )}
      </PageToolbar>

      {ordersQuery.isLoading ? (
        <LoadingState message="Loading test orders..." />
      ) : ordersQuery.isError ? (
        <ErrorState message={ordersQuery.error.message} onRetry={() => ordersQuery.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No test orders found"
          description="Create a diagnostic test order to generate specimen collection tasks and patient billing."
          action={can(PERMISSIONS.ORDERS_CREATE) ? <Button onClick={() => setCreateOpen(true)}>Create First Order</Button> : undefined}
        />
      ) : (
        <TableContainer
          footer={
            meta ? (
              <PaginationControls
                page={meta.page || 1}
                totalPages={meta.totalPages || 1}
                total={meta.total || rows.length}
                onPageChange={setPage}
              />
            ) : undefined
          }
        >
          <table className="dcms-table">
            <thead>
              <tr>
                <th>Order #</th>
                <th>Patient</th>
                <th>Priority</th>
                <th>Workflow Status</th>
                <th>Billing</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id}>
                  <td className="whitespace-nowrap">
                    <div className="font-mono text-xs font-medium text-[#123C32]">{o.order_number}</div>
                    <div className="text-xs text-[#78847D]">{o.item_count} test(s)</div>
                  </td>
                  <td>
                    <div className="font-medium text-[#17251F]">{o.patient_name}</div>
                    <div className="text-xs font-mono text-[#78847D]">{o.patient_code}</div>
                  </td>
                  <td><StatusBadge status={o.priority} /></td>
                  <td><StatusBadge status={o.status} /></td>
                  <td>
                    {o.invoice_number ? (
                      <div className="text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[#17251F]">{o.invoice_number}</span>
                          <StatusBadge status={o.payment_status || 'unpaid'} />
                        </div>
                        <div className="font-mono text-[#78847D] mt-0.5 tabular-nums whitespace-nowrap">
                          Total {o.total_amount} · Due {o.due_amount}
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs text-[#78847D]">—</span>
                    )}
                  </td>
                  <td className="text-right">
                    <ActionCell>
                      <Button variant="ghost" size="sm" onClick={() => setSelectedId(o.id)}>
                        <Eye className="h-3.5 w-3.5" />
                        Inspect
                      </Button>
                      {o.invoice_id && can(PERMISSIONS.BILLING_VIEW) && (
                        <Link to={`/billing?selected=${o.invoice_id}`}>
                          <Button variant="secondary" size="sm">Invoice</Button>
                        </Link>
                      )}
                    </ActionCell>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableContainer>
      )}

      {/* Create Test Order Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Diagnostic Test Order"
        subtitle="Creates the test order, specimen sample labels, and linked invoice atomically."
        maxWidth="max-w-3xl"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <FormField label="Patient" required>
              <Select required value={patientId} onChange={(e) => setPatientId(e.target.value)}>
                <option value="">Select patient...</option>
                {(patientsQuery.data || []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name} ({p.patient_code})
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Referring Doctor">
              <Select value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
                <option value="">Self / Walk-in</option>
                {(doctorsQuery.data || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Priority" required>
              <Select value={priority} onChange={(e) => setPriority(e.target.value as 'routine' | 'urgent' | 'stat')}>
                <option value="routine">Routine</option>
                <option value="urgent">Urgent</option>
                <option value="stat">STAT</option>
              </Select>
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-semibold text-[#17251F] mb-2">Diagnostic Tests</p>
              <div className="max-h-56 overflow-y-auto rounded-lg border border-[#E8EDE9] divide-y divide-[#E8EDE9]">
                {(testsQuery.data || []).length === 0 ? (
                  <p className="p-3 text-xs text-[#78847D]">No active tests configured in catalog.</p>
                ) : (
                  (testsQuery.data || []).map((t) => (
                    <label key={t.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[#EAF4EE]/40 cursor-pointer">
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-[#D5DFD9] accent-[#16834B] shrink-0"
                          checked={selectedTestIds.includes(t.id)}
                          onChange={() => toggleId(selectedTestIds, setSelectedTestIds, t.id)}
                        />
                        <span className="text-[#17251F] truncate">
                          <strong className="font-mono text-[#123C32]">{t.test_code}</strong> {t.name}
                        </span>
                      </span>
                      <span className="font-mono font-medium text-[#17251F] tabular-nums shrink-0">{t.price}</span>
                    </label>
                  ))
                )}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-[#17251F] mb-2">Test Packages</p>
              <div className="max-h-56 overflow-y-auto rounded-lg border border-[#E8EDE9] divide-y divide-[#E8EDE9]">
                {(packagesQuery.data || []).length === 0 ? (
                  <p className="p-3 text-xs text-[#78847D]">No active packages configured.</p>
                ) : (
                  (packagesQuery.data || []).map((p) => (
                    <label key={p.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[#EAF4EE]/40 cursor-pointer">
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-[#D5DFD9] accent-[#16834B] shrink-0"
                          checked={selectedPackageIds.includes(p.id)}
                          onChange={() => toggleId(selectedPackageIds, setSelectedPackageIds, p.id)}
                        />
                        <span className="text-[#17251F] truncate">
                          <strong className="font-mono text-[#123C32]">{p.package_code}</strong> {p.name}
                        </span>
                      </span>
                      <span className="font-mono font-medium text-[#17251F] tabular-nums shrink-0">{p.package_price}</span>
                    </label>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {can(PERMISSIONS.BILLING_DISCOUNT) && (
              <>
                <FormField label="Discount Amount">
                  <Input type="number" step="0.01" min={0} value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} />
                </FormField>
                <FormField label="Discount Reason">
                  <Input value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} placeholder="Optional note" />
                </FormField>
              </>
            )}
            <FormField label="Additional Charges">
              <Input type="number" step="0.01" min={0} value={additionalCharges} onChange={(e) => setAdditionalCharges(e.target.value)} />
            </FormField>
          </div>

          <FormField label="Clinical Notes">
            <Textarea rows={2} value={clinicalNotes} onChange={(e) => setClinicalNotes(e.target.value)} />
          </FormField>

          {previewTotals && (
            <div className="rounded-lg border border-[#E8EDE9] bg-[#F7F9F8] px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="text-[#17251F]">
                <span className="text-[#78847D]">Subtotal:</span>{' '}
                <strong className="font-mono tabular-nums">{previewTotals.subtotalAmount}</strong>
                <span className="mx-2 text-[#D5DFD9]">·</span>
                <span className="text-[#78847D]">Discount:</span>{' '}
                <strong className="font-mono tabular-nums">{previewTotals.discountAmount}</strong>
                <span className="mx-2 text-[#D5DFD9]">·</span>
                <span className="text-[#78847D]">Additional:</span>{' '}
                <strong className="font-mono tabular-nums">{previewTotals.additionalCharges}</strong>
              </div>
              <div className="text-sm font-semibold text-[#16834B] font-mono tabular-nums">
                Estimated Total: {previewTotals.totalAmount}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createMutation.isPending}>Submit Test Order</Button>
          </div>
        </form>
      </Modal>

      {/* Order Inspection Modal */}
      <Modal
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        title={detailQuery.data ? `Order ${detailQuery.data.order.order_number}` : 'Test Order Details'}
        maxWidth="max-w-4xl"
      >
        {detailQuery.isLoading ? (
          <LoadingState message="Loading order timeline..." />
        ) : detailQuery.data ? (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E8EDE9] bg-[#F7F9F8] p-4 text-xs">
              <div className="min-w-0">
                <p className="font-semibold text-[#17251F]">
                  {detailQuery.data.order.patient_name} ({detailQuery.data.order.patient_code})
                </p>
                <p className="text-[#78847D] mt-0.5">
                  Referrer: {detailQuery.data.order.doctor_name || 'Self / Walk-in'} · Ordered{' '}
                  {new Date(detailQuery.data.order.ordered_at).toLocaleString()}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={detailQuery.data.order.priority} />
                <StatusBadge status={detailQuery.data.order.status} />
                {can(PERMISSIONS.ORDERS_CANCEL) &&
                  !['verified', 'approved', 'released', 'cancelled'].includes(detailQuery.data.order.status) && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setCancelOrderId(detailQuery.data!.order.id)}
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Cancel Order
                    </Button>
                  )}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#78847D] mb-2">Ordered Tests & Workflow</h3>
              <div className="border border-[#E8EDE9] rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="dcms-table dcms-table--compact">
                    <thead>
                      <tr>
                        <th>Test</th>
                        <th>Specimen</th>
                        <th>Technician</th>
                        <th>Workflow Stage</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailQuery.data.items.map((item) => (
                        <tr key={item.id}>
                          <td className="font-medium text-[#17251F]">{item.test_name_snapshot}</td>
                          <td className="text-[#78847D]">{item.specimen_type_snapshot}</td>
                          <td className="text-[#78847D]">{item.assigned_technician_name || 'Unassigned'}</td>
                          <td><StatusBadge status={item.workflow_status} /></td>
                          <td className="font-mono text-[#17251F] tabular-nums whitespace-nowrap">
                            {item.numeric_value ?? item.text_value ?? '—'} {item.unit || ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#78847D] mb-2">Specimen Samples</h3>
                <div className="border border-[#E8EDE9] rounded-lg divide-y divide-[#E8EDE9] text-xs">
                  {detailQuery.data.samples.map((s) => (
                    <div key={s.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono font-medium text-[#123C32]">{s.sample_code}</span>
                        <span className="text-[#78847D] ml-2">({s.specimen_type})</span>
                      </div>
                      <StatusBadge status={s.status} />
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#78847D] mb-2">Status Timeline</h3>
                <div className="border border-[#E8EDE9] rounded-lg divide-y divide-[#E8EDE9] text-xs max-h-44 overflow-y-auto">
                  {detailQuery.data.history.map((h) => (
                    <div key={h.id} className="px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[#17251F]">
                          {h.from_status ? `${h.from_status} → ` : ''}{h.to_status}
                        </span>
                        <span className="font-mono text-[#78847D] shrink-0">{new Date(h.changed_at).toLocaleTimeString()}</span>
                      </div>
                      {h.reason && <p className="text-[#78847D] mt-0.5">{h.reason}</p>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(cancelOrderId)}
        onClose={() => setCancelOrderId(null)}
        title="Cancel Test Order"
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            cancelMutation.mutate();
          }}
          className="space-y-4"
        >
          <FormField label="Cancellation Reason" required>
            <Textarea rows={3} required minLength={3} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCancelOrderId(null)}>Back</Button>
            <Button type="submit" variant="danger" loading={cancelMutation.isPending}>Confirm Cancel</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
