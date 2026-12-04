import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Plus } from 'lucide-react';
import { PERMISSIONS } from '../../shared/permissions';
import {
  Button,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  KpiCard,
  LoadingState,
  Modal,
  PageToolbar,
  PaginationControls,
  SearchBar,
  Select,
  TableContainer,
  Textarea,
} from '../components/ui/Primitives';
import { useToast } from '../components/ui/ToastContext';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

interface ExpenseRow {
  id: string;
  expense_number: string;
  category_name: string;
  expense_date: string;
  amount: string;
  payment_method: string;
  description: string;
  responsible_staff_name: string | null;
  recorded_by_username: string;
  has_receipt: boolean;
}

export function ExpensesPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [categoryId, setCategoryId] = useState('');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [description, setDescription] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  const catsQuery = useQuery({
    queryKey: ['expense-categories'],
    queryFn: async () => (await apiRequest<Array<{ id: string; name: string }>>('/api/v1/expenses/categories')).data,
  });

  const expensesQuery = useQuery({
    queryKey: ['expenses', page, search, fromDate, toDate],
    queryFn: async () =>
      apiRequest<{ items: ExpenseRow[]; totalAmount: string }>(
        `/api/v1/expenses?page=${page}&pageSize=20&search=${encodeURIComponent(search)}&from=${fromDate}&to=${toDate}`
      ),
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const formData = new FormData();
      formData.append('categoryId', categoryId || catsQuery.data?.[0]?.id || '');
      formData.append('expenseDate', expenseDate);
      formData.append('amount', amount);
      formData.append('paymentMethod', paymentMethod);
      formData.append('description', description);
      if (receiptFile) {
        formData.append('receipt', receiptFile);
      }
      return apiRequest('/api/v1/expenses', {
        method: 'POST',
        body: formData,
        rawBody: true,
      });
    },
    onSuccess: () => {
      notify('success', 'Expense recorded.');
      setModalOpen(false);
      setAmount('');
      setDescription('');
      setReceiptFile(null);
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to save expense.'),
  });

  const items = expensesQuery.data?.data?.items || [];
  const totalAmount = expensesQuery.data?.data?.totalAmount || '0.00';
  const meta = expensesQuery.data?.meta;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard label="Filtered Total Expenses" value={totalAmount} />
        <KpiCard label="Recorded Entries" value={meta?.total ?? items.length} />
        <div className="dcms-card px-5 py-4 h-full flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#78847D] leading-snug">New Expense</p>
            <p className="text-xs text-[#78847D] mt-1 leading-snug">Supports PDF/image receipt upload</p>
          </div>
          {can(PERMISSIONS.EXPENSES_MANAGE) && (
            <Button
              size="sm"
              onClick={() => {
                setCategoryId(catsQuery.data?.[0]?.id || '');
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Record
            </Button>
          )}
        </div>
      </div>

      <PageToolbar className="sm:justify-start">
        <SearchBar value={search} onChange={setSearch} placeholder="Search expense # or description..." />
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto">
          <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-full sm:w-40" aria-label="From date" />
          <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-full sm:w-40" aria-label="To date" />
        </div>
      </PageToolbar>

      {expensesQuery.isLoading ? (
        <LoadingState message="Loading expense ledger..." />
      ) : expensesQuery.isError ? (
        <ErrorState message={expensesQuery.error.message} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No expenses found"
          description="Record operational center expenses with optional receipt attachments."
        />
      ) : (
        <TableContainer
          footer={
            meta && (
              <PaginationControls
                page={meta.page || 1}
                totalPages={meta.totalPages || 1}
                total={meta.total || items.length}
                onPageChange={setPage}
              />
            )
          }
        >
          <table className="dcms-table">
            <thead>
              <tr>
                <th>Expense #</th>
                <th>Date</th>
                <th>Category & Description</th>
                <th>Method</th>
                <th className="text-right">Amount</th>
                <th className="text-right">Receipt</th>
              </tr>
            </thead>
            <tbody>
              {items.map((exp) => (
                <tr key={exp.id}>
                  <td className="font-mono text-xs font-semibold text-[#123C32] whitespace-nowrap">{exp.expense_number}</td>
                  <td className="font-mono text-xs text-[#78847D] whitespace-nowrap">{exp.expense_date.slice(0, 10)}</td>
                  <td>
                    <div className="font-medium text-[#17251F]">{exp.category_name}</div>
                    <div className="text-xs text-[#78847D]">{exp.description}</div>
                  </td>
                  <td className="text-xs text-[#78847D] whitespace-nowrap">{exp.payment_method}</td>
                  <td className="text-right font-mono font-medium tabular-nums text-[#17251F] whitespace-nowrap">{exp.amount}</td>
                  <td className="text-right whitespace-nowrap">
                    {exp.has_receipt ? (
                      <a
                        href={`/api/v1/expenses/${exp.id}/receipt`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#16834B] hover:text-[#126C3E] hover:underline"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        View
                      </a>
                    ) : (
                      <span className="text-xs text-[#78847D]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableContainer>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Record Expense" maxWidth="max-w-lg">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Category" required>
              <Select required value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                {(catsQuery.data || []).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
            </FormField>
            <FormField label="Expense Date" required>
              <Input type="date" required value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} />
            </FormField>
            <FormField label="Amount" required>
              <Input type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
            </FormField>
            <FormField label="Payment Method" required>
              <Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                <option value="Cash">Cash</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Card">Card</option>
                <option value="Mobile Financial Service">Mobile Financial Service</option>
              </Select>
            </FormField>
          </div>
          <FormField label="Description" required>
            <Textarea rows={2} required minLength={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </FormField>
          <FormField label="Receipt Attachment (PDF, PNG, JPEG, WebP · max 5 MB)">
            <input
              type="file"
              accept=".pdf,image/png,image/jpeg,image/webp"
              onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
              className="block w-full max-w-full text-xs text-[#78847D] file:mr-3 file:rounded-md file:border file:border-[#D5DFD9] file:bg-[#F7F9F8] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-[#17251F] hover:file:bg-[#EAF4EE]"
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createMutation.isPending}>Save Expense</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
