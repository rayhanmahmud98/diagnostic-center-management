import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Eye, Printer, RotateCcw } from 'lucide-react';
import { BRAND_IDENTITY } from '../../shared/brand';
import { PERMISSIONS } from '../../shared/permissions';
import {
  ActionCell,
  Button,
  CheckboxField,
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

interface InvoiceRow {
  id: string;
  invoice_number: string;
  order_number: string;
  patient_code: string;
  patient_name: string;
  patient_phone: string;
  total_amount: string;
  paid_amount: string;
  refunded_amount: string;
  due_amount: string;
  payment_status: string;
  issued_at: string;
}

interface InvoiceDetail {
  invoice: InvoiceRow & {
    subtotal_amount: string;
    discount_amount: string;
    discount_reason: string | null;
    additional_charges: string;
    additional_charges_note: string | null;
    patient_address: string | null;
  };
  items: Array<{ id: string; description: string; quantity: number; unit_price: string; line_total: string }>;
  payments: Array<{
    id: string;
    receipt_number: string;
    amount: string;
    payment_method: string;
    reference_number: string | null;
    received_by_username: string | null;
    paid_at: string;
  }>;
  refunds: Array<{
    id: string;
    refund_number: string;
    amount: string;
    refund_method: string;
    reason: string;
    authorized_by_username: string | null;
    refunded_at: string;
  }>;
}

export function BillingPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const [search, setSearch] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('selected'));

  // Payment form state
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payIdemKey, setPayIdemKey] = useState('');

  // Refund form state
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundMethod, setRefundMethod] = useState('Cash');
  const [refundReason, setRefundReason] = useState('');
  const [refundIdemKey, setRefundIdemKey] = useState('');

  const invoicesQuery = useQuery({
    queryKey: ['invoices', page, search, dueOnly],
    queryFn: async () =>
      apiRequest<InvoiceRow[]>(
        `/api/v1/billing/invoices?page=${page}&pageSize=20&search=${encodeURIComponent(search)}&dueOnly=${dueOnly}`
      ),
  });

  const detailQuery = useQuery({
    queryKey: ['invoice-detail', selectedId],
    queryFn: async () => (await apiRequest<InvoiceDetail>(`/api/v1/billing/invoices/${selectedId}`)).data,
    enabled: Boolean(selectedId),
  });

  const postPayment = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/billing/invoices/${selectedId}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(payAmount),
          paymentMethod: payMethod,
          referenceNumber: payRef,
          notes: payNotes,
          idempotencyKey: payIdemKey,
        }),
      }),
    onSuccess: () => {
      notify('success', 'Payment posted and receipt generated.');
      setPayOpen(false);
      setPayAmount('');
      setPayRef('');
      setPayNotes('');
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['invoice-detail', selectedId] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Payment failed.'),
  });

  const postRefund = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/billing/invoices/${selectedId}/refunds`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(refundAmount),
          refundMethod,
          reason: refundReason,
          idempotencyKey: refundIdemKey,
        }),
      }),
    onSuccess: () => {
      notify('success', 'Refund authorized and recorded.');
      setRefundOpen(false);
      setRefundAmount('');
      setRefundReason('');
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['invoice-detail', selectedId] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Refund failed.'),
  });

  const rows = invoicesQuery.data?.data || [];
  const meta = invoicesQuery.data?.meta;

  return (
    <div className="space-y-5">
      <PageToolbar>
        <SearchBar
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search invoice #, order #, patient..."
        />
        <CheckboxField
          checked={dueOnly}
          onChange={(checked) => {
            setDueOnly(checked);
            setPage(1);
          }}
          label="Show Outstanding Dues Only"
        />
      </PageToolbar>

      {invoicesQuery.isLoading ? (
        <LoadingState message="Loading billing ledger..." />
      ) : invoicesQuery.isError ? (
        <ErrorState message={invoicesQuery.error.message} onRetry={() => invoicesQuery.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No invoices found"
          description="Invoices are automatically generated when diagnostic test orders are created."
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
                <th>Invoice #</th>
                <th>Patient</th>
                <th className="text-right">Total</th>
                <th className="text-right">Paid</th>
                <th className="text-right">Due</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((inv) => (
                <tr key={inv.id}>
                  <td className="whitespace-nowrap">
                    <div className="font-mono text-xs font-medium text-[#123C32]">{inv.invoice_number}</div>
                    <div className="text-xs font-mono text-[#78847D]">{inv.order_number}</div>
                  </td>
                  <td>
                    <div className="font-medium text-[#17251F]">{inv.patient_name}</div>
                    <div className="text-xs font-mono text-[#78847D]">{inv.patient_code}</div>
                  </td>
                  <td className="text-right font-mono tabular-nums whitespace-nowrap">{inv.total_amount}</td>
                  <td className="text-right font-mono tabular-nums text-[#16834B] whitespace-nowrap">{inv.paid_amount}</td>
                  <td className="text-right font-mono tabular-nums font-medium text-[#D92332] whitespace-nowrap">{inv.due_amount}</td>
                  <td><StatusBadge status={inv.payment_status} /></td>
                  <td className="text-right">
                    <ActionCell>
                      <Button variant="ghost" size="sm" onClick={() => setSelectedId(inv.id)}>
                        <Eye className="h-3.5 w-3.5" />
                        Open
                      </Button>
                    </ActionCell>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableContainer>
      )}

      {/* Invoice Detail & Receipt Modal */}
      <Modal
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        title={detailQuery.data ? `Invoice ${detailQuery.data.invoice.invoice_number}` : 'Invoice Details'}
        maxWidth="max-w-3xl"
      >
        {detailQuery.isLoading ? (
          <LoadingState message="Loading invoice..." />
        ) : detailQuery.data ? (
          <div className="space-y-5 text-sm print-container">
            {/* Branded Letterhead for Print & Receipt View */}
            <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#123C32] pb-4">
              <div className="flex items-start gap-3">
                <img
                  src={BRAND_IDENTITY.logoFullPath}
                  alt={BRAND_IDENTITY.businessName}
                  className="h-12 w-auto object-contain shrink-0"
                />
                <div>
                  <p className="text-xs font-semibold text-[#123C32]">{BRAND_IDENTITY.businessType}</p>
                  <p className="text-[11px] text-[#78847D] max-w-xs">{BRAND_IDENTITY.address}</p>
                  <p className="text-[11px] text-[#78847D] font-mono">
                    {BRAND_IDENTITY.phone} · {BRAND_IDENTITY.websiteLabel}
                  </p>
                </div>
              </div>
              <div className="text-right font-mono text-xs">
                <p className="font-bold text-[#17251F]">{detailQuery.data.invoice.invoice_number}</p>
                <p className="text-[#78847D]">Order: {detailQuery.data.invoice.order_number}</p>
                <p className="text-[#78847D]">
                  Issued: {new Date(detailQuery.data.invoice.issued_at).toLocaleString()}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E8EDE9] pb-4">
              <div className="min-w-0">
                <p className="font-semibold text-[#17251F]">{detailQuery.data.invoice.patient_name}</p>
                <p className="text-xs font-mono text-[#78847D]">
                  Patient ID: {detailQuery.data.invoice.patient_code} · Phone: {detailQuery.data.invoice.patient_phone}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 no-print">
                <StatusBadge status={detailQuery.data.invoice.payment_status} />
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" />
                  Print Receipt
                </Button>
                {can(PERMISSIONS.BILLING_COLLECT) &&
                  Number(detailQuery.data.invoice.due_amount) > 0 &&
                  detailQuery.data.invoice.payment_status !== 'void' && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setPayAmount(detailQuery.data!.invoice.due_amount);
                        setPayIdemKey(`pay-${selectedId}-${Date.now()}`);
                        setPayOpen(true);
                      }}
                    >
                      <Banknote className="h-3.5 w-3.5" />
                      Collect Payment
                    </Button>
                  )}
                {can(PERMISSIONS.BILLING_REFUND) &&
                  Number(detailQuery.data.invoice.paid_amount) > Number(detailQuery.data.invoice.refunded_amount) && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        setRefundIdemKey(`ref-${selectedId}-${Date.now()}`);
                        setRefundOpen(true);
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Refund
                    </Button>
                  )}
              </div>
            </div>

            <div className="border border-[#E8EDE9] rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="dcms-table dcms-table--compact">
                  <thead>
                    <tr>
                      <th>Description</th>
                      <th className="text-right">Qty</th>
                      <th className="text-right">Unit Price</th>
                      <th className="text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detailQuery.data.items.map((item) => (
                      <tr key={item.id}>
                        <td className="text-[#17251F]">{item.description}</td>
                        <td className="text-right font-mono tabular-nums">{item.quantity}</td>
                        <td className="text-right font-mono tabular-nums">{item.unit_price}</td>
                        <td className="text-right font-mono font-medium tabular-nums">{item.line_total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 rounded-lg border border-[#E8EDE9] bg-[#F7F9F8] p-4 text-xs">
              <div><span className="text-[#78847D]">Subtotal:</span> <strong className="font-mono text-[#17251F] tabular-nums">{detailQuery.data.invoice.subtotal_amount}</strong></div>
              <div><span className="text-[#78847D]">Discount:</span> <strong className="font-mono text-[#17251F] tabular-nums">{detailQuery.data.invoice.discount_amount}</strong></div>
              <div><span className="text-[#78847D]">Additional:</span> <strong className="font-mono text-[#17251F] tabular-nums">{detailQuery.data.invoice.additional_charges}</strong></div>
              <div><span className="text-[#78847D]">Total Billed:</span> <strong className="font-mono text-[#17251F] tabular-nums">{detailQuery.data.invoice.total_amount}</strong></div>
              <div><span className="text-[#78847D]">Paid:</span> <strong className="font-mono text-[#16834B] tabular-nums">{detailQuery.data.invoice.paid_amount}</strong></div>
              <div><span className="text-[#78847D]">Outstanding Due:</span> <strong className="font-mono text-[#D92332] tabular-nums">{detailQuery.data.invoice.due_amount}</strong></div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase text-[#78847D] mb-2">Payment Transactions</h3>
              {detailQuery.data.payments.length === 0 ? (
                <p className="text-xs text-[#78847D]">No payments posted yet.</p>
              ) : (
                <div className="border border-[#E8EDE9] rounded-lg divide-y divide-[#E8EDE9] text-xs">
                  {detailQuery.data.payments.map((p) => (
                    <div key={p.id} className="px-3 py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="font-mono font-medium text-[#17251F]">{p.receipt_number}</span>
                        <span className="text-[#78847D] ml-2">
                          {p.payment_method} {p.reference_number ? `(${p.reference_number})` : ''} · By {p.received_by_username || 'Staff'}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-[#16834B] tabular-nums shrink-0">{p.amount}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {detailQuery.data.refunds.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold uppercase text-[#78847D] mb-2">Refund History</h3>
                <div className="border border-[#F4C4C8] rounded-lg divide-y divide-[#F4C4C8] text-xs">
                  {detailQuery.data.refunds.map((r) => (
                    <div key={r.id} className="px-3 py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="font-mono font-medium text-[#17251F]">{r.refund_number}</span>
                        <span className="text-[#78847D] ml-2">{r.refund_method} · Reason: {r.reason}</span>
                      </div>
                      <span className="font-mono font-semibold text-[#D92332] tabular-nums shrink-0">-{r.amount}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-[#E8EDE9] pt-3 text-center text-xs text-[#78847D]">
              {BRAND_IDENTITY.invoiceFooterNote}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Collect Payment Modal */}
      <Modal open={payOpen} onClose={() => setPayOpen(false)} title="Post Payment Transaction" maxWidth="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            postPayment.mutate();
          }}
          className="space-y-4"
        >
          <FormField label="Payment Amount" required>
            <Input type="number" step="0.01" min="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
          </FormField>
          <FormField label="Payment Method" required>
            <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
              <option value="Cash">Cash</option>
              <option value="Card">Card</option>
              <option value="Mobile Financial Service">Mobile Financial Service</option>
              <option value="Bank Transfer">Bank Transfer</option>
            </Select>
          </FormField>
          <FormField label="Reference / Transaction ID">
            <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Optional card/MFS ref" />
          </FormField>
          <FormField label="Notes">
            <Textarea rows={2} value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPayOpen(false)}>Cancel</Button>
            <Button type="submit" loading={postPayment.isPending}>Confirm Payment</Button>
          </div>
        </form>
      </Modal>

      {/* Refund Modal */}
      <Modal open={refundOpen} onClose={() => setRefundOpen(false)} title="Authorize Patient Refund" maxWidth="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            postRefund.mutate();
          }}
          className="space-y-4"
        >
          <FormField label="Refund Amount" required>
            <Input type="number" step="0.01" min="0.01" required value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} />
          </FormField>
          <FormField label="Refund Method" required>
            <Select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}>
              <option value="Cash">Cash</option>
              <option value="Card">Card Reversal</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Mobile Financial Service">Mobile Financial Service</option>
            </Select>
          </FormField>
          <FormField label="Authorization Reason" required>
            <Textarea rows={3} required minLength={5} value={refundReason} onChange={(e) => setRefundReason(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRefundOpen(false)}>Cancel</Button>
            <Button type="submit" variant="danger" loading={postRefund.isPending}>Authorize Refund</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
