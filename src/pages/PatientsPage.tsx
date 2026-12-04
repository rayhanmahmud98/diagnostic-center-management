import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, Pencil, Plus } from 'lucide-react';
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

interface PatientRow {
  id: string;
  patient_code: string;
  full_name: string;
  gender: 'male' | 'female' | 'other' | 'undisclosed';
  date_of_birth: string | null;
  age_years: number | null;
  phone: string;
  email: string | null;
  address: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  blood_group: string | null;
  medical_history: string | null;
  allergies: string | null;
  notes: string | null;
  created_at: string;
}

interface PatientDetail {
  patient: PatientRow;
  visits: Array<{ id: string; visit_code: string; visit_date: string; token_number: number; status: string }>;
  orders: Array<{ id: string; order_number: string; status: string; priority: string; ordered_at: string; doctor_name: string | null }>;
  invoices: Array<{ id: string; invoice_number: string; total_amount: string; paid_amount: string; due_amount: string; payment_status: string }>;
  payments: Array<{ id: string; receipt_number: string; invoice_number: string; amount: string; payment_method: string; paid_at: string }>;
  reports: Array<{ id: string; report_number: string; version: number; status: string; order_number: string; created_at: string }>;
}

const patientFormSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required'),
  gender: z.enum(['male', 'female', 'other', 'undisclosed']),
  dateOfBirth: z.string().optional().or(z.literal('')),
  ageYears: z.string().optional().or(z.literal('')),
  phone: z.string().trim().min(5, 'Phone number is required'),
  email: z.string().trim().email('Invalid email').optional().or(z.literal('')),
  address: z.string().optional().or(z.literal('')),
  emergencyContactName: z.string().optional().or(z.literal('')),
  emergencyContactPhone: z.string().optional().or(z.literal('')),
  bloodGroup: z.string().optional().or(z.literal('')),
  medicalHistory: z.string().optional().or(z.literal('')),
  allergies: z.string().optional().or(z.literal('')),
  notes: z.string().optional().or(z.literal('')),
});

type PatientFormValues = z.infer<typeof patientFormSchema>;

export function PatientsPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PatientRow | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('selected'));

  useEffect(() => {
    if (searchParams.get('new') === '1' && can(PERMISSIONS.PATIENTS_CREATE)) {
      setEditing(null);
      setModalOpen(true);
    }
  }, [searchParams, can]);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['patients', page, search],
    queryFn: async () =>
      apiRequest<PatientRow[]>(`/api/v1/patients?page=${page}&pageSize=20&search=${encodeURIComponent(search)}`),
  });

  const detailQuery = useQuery({
    queryKey: ['patient-detail', selectedId],
    queryFn: async () => (await apiRequest<PatientDetail>(`/api/v1/patients/${selectedId}`)).data,
    enabled: Boolean(selectedId),
  });

  const form = useForm<PatientFormValues>({
    resolver: zodResolver(patientFormSchema),
    defaultValues: {
      fullName: '',
      gender: 'female',
      dateOfBirth: '',
      ageYears: '',
      phone: '',
      email: '',
      address: '',
      emergencyContactName: '',
      emergencyContactPhone: '',
      bloodGroup: '',
      medicalHistory: '',
      allergies: '',
      notes: '',
    },
  });

  const openCreate = () => {
    setEditing(null);
    form.reset({
      fullName: '',
      gender: 'female',
      dateOfBirth: '',
      ageYears: '',
      phone: '',
      email: '',
      address: '',
      emergencyContactName: '',
      emergencyContactPhone: '',
      bloodGroup: '',
      medicalHistory: '',
      allergies: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (row: PatientRow) => {
    setEditing(row);
    form.reset({
      fullName: row.full_name,
      gender: row.gender,
      dateOfBirth: row.date_of_birth ? row.date_of_birth.slice(0, 10) : '',
      ageYears: row.age_years != null ? String(row.age_years) : '',
      phone: row.phone,
      email: row.email || '',
      address: row.address || '',
      emergencyContactName: row.emergency_contact_name || '',
      emergencyContactPhone: row.emergency_contact_phone || '',
      bloodGroup: row.blood_group || '',
      medicalHistory: row.medical_history || '',
      allergies: row.allergies || '',
      notes: row.notes || '',
    });
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async (vals: PatientFormValues) => {
      const payload = {
        ...vals,
        ageYears: vals.ageYears ? Number.parseInt(vals.ageYears, 10) : null,
      };
      if (editing) {
        return apiRequest<PatientRow>(`/api/v1/patients/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      }
      return apiRequest<PatientRow>('/api/v1/patients', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      notify('success', editing ? 'Patient record updated.' : 'Patient registered successfully.');
      setModalOpen(false);
      if (searchParams.has('new')) {
        searchParams.delete('new');
        setSearchParams(searchParams);
      }
      queryClient.invalidateQueries({ queryKey: ['patients'] });
      if (selectedId) queryClient.invalidateQueries({ queryKey: ['patient-detail', selectedId] });
    },
    onError: (err) => {
      notify('error', err instanceof Error ? err.message : 'Unable to save patient.');
    },
  });

  const rows = data?.data || [];
  const meta = data?.meta;

  return (
    <div className="space-y-5">
      <PageToolbar>
        <SearchBar
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search by patient ID, name, or phone..."
        />
        {can(PERMISSIONS.PATIENTS_CREATE) && (
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Register Patient
          </Button>
        )}
      </PageToolbar>

      {isLoading ? (
        <LoadingState message="Loading patient directory..." />
      ) : isError ? (
        <ErrorState message={error.message} onRetry={() => refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No patients found"
          description={search ? 'No patients matched your search query.' : 'Register your first patient to create appointments, orders, and diagnostic reports.'}
          action={
            can(PERMISSIONS.PATIENTS_CREATE) ? (
              <Button onClick={openCreate}>Register First Patient</Button>
            ) : undefined
          }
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
                <th>Patient ID</th>
                <th>Full Name</th>
                <th>Gender / Age</th>
                <th>Phone</th>
                <th>Registered</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="font-mono text-xs font-medium text-[#123C32] whitespace-nowrap">{p.patient_code}</td>
                  <td>
                    <div className="font-medium text-[#17251F]">{p.full_name}</div>
                    {p.allergies && <div className="text-xs text-[#D92332]">Allergy: {p.allergies}</div>}
                  </td>
                  <td className="text-[#78847D] capitalize whitespace-nowrap">
                    {p.gender} {p.age_years != null ? `· ${p.age_years}y` : ''}
                  </td>
                  <td className="font-mono text-xs text-[#17251F] whitespace-nowrap">{p.phone}</td>
                  <td className="font-mono text-xs text-[#78847D] tabular-nums whitespace-nowrap">
                    {new Date(p.created_at).toLocaleDateString()}
                  </td>
                  <td className="text-right">
                    <ActionCell>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`View history for ${p.full_name}`}
                        onClick={() => setSelectedId(p.id)}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        History
                      </Button>
                      {can(PERMISSIONS.PATIENTS_EDIT) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Edit ${p.full_name}`}
                          onClick={() => openEdit(p)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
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

      {/* Register / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Patient · ${editing.patient_code}` : 'Register New Patient'}
        subtitle="Unique patient ID is automatically assigned upon registration."
      >
        <form onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Full Name" required error={form.formState.errors.fullName?.message}>
              <Input {...form.register('fullName')} placeholder="e.g. Nadia Rahman" />
            </FormField>
            <FormField label="Phone" required error={form.formState.errors.phone?.message}>
              <Input {...form.register('phone')} placeholder="+1 555 010 2930" />
            </FormField>
            <FormField label="Gender" required>
              <Select {...form.register('gender')}>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
                <option value="undisclosed">Undisclosed</option>
              </Select>
            </FormField>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Date of Birth">
                <Input type="date" {...form.register('dateOfBirth')} />
              </FormField>
              <FormField label="Age (Years)">
                <Input type="number" min={0} max={150} {...form.register('ageYears')} placeholder="Auto" />
              </FormField>
            </div>
            <FormField label="Email" error={form.formState.errors.email?.message}>
              <Input type="email" {...form.register('email')} />
            </FormField>
            <FormField label="Blood Group">
              <Input {...form.register('bloodGroup')} placeholder="e.g. O+" />
            </FormField>
            <FormField label="Emergency Contact Name">
              <Input {...form.register('emergencyContactName')} />
            </FormField>
            <FormField label="Emergency Contact Phone">
              <Input {...form.register('emergencyContactPhone')} />
            </FormField>
          </div>
          <FormField label="Address">
            <Input {...form.register('address')} />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Allergies">
              <Textarea rows={2} {...form.register('allergies')} />
            </FormField>
            <FormField label="Relevant Medical History">
              <Textarea rows={2} {...form.register('medicalHistory')} />
            </FormField>
          </div>
          <FormField label="Clinical / Registration Notes">
            <Textarea rows={2} {...form.register('notes')} />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saveMutation.isPending}>
              {editing ? 'Save Changes' : 'Register Patient'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Patient History Modal */}
      <Modal
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        title={detailQuery.data ? `${detailQuery.data.patient.full_name} (${detailQuery.data.patient.patient_code})` : 'Patient Profile & History'}
        maxWidth="max-w-4xl"
      >
        {detailQuery.isLoading ? (
          <LoadingState message="Loading clinical history..." />
        ) : detailQuery.isError ? (
          <ErrorState message={detailQuery.error.message} />
        ) : detailQuery.data ? (
          <div className="space-y-6 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-lg border border-[#E8EDE9] bg-[#F7F9F8] p-4 text-xs">
              <div className="min-w-0">
                <span className="text-[#78847D]">Gender / Age</span>
                <p className="font-medium text-[#17251F] mt-0.5 capitalize">
                  {detailQuery.data.patient.gender} · {detailQuery.data.patient.age_years ?? 'N/A'} yrs
                </p>
              </div>
              <div className="min-w-0">
                <span className="text-[#78847D]">Phone</span>
                <p className="font-mono font-medium text-[#17251F] mt-0.5 break-all">{detailQuery.data.patient.phone}</p>
              </div>
              <div className="min-w-0">
                <span className="text-[#78847D]">Blood Group</span>
                <p className="font-medium text-[#17251F] mt-0.5">{detailQuery.data.patient.blood_group || 'Not recorded'}</p>
              </div>
              <div className="min-w-0">
                <span className="text-[#78847D]">Allergies</span>
                <p className="font-medium text-[#D92332] mt-0.5 break-words">{detailQuery.data.patient.allergies || 'None recorded'}</p>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#78847D] mb-2">
                Test Orders ({detailQuery.data.orders.length})
              </h3>
              {detailQuery.data.orders.length === 0 ? (
                <p className="text-xs text-[#78847D]">No previous test orders.</p>
              ) : (
                <div className="border border-[#E8EDE9] rounded-lg overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="dcms-table dcms-table--compact">
                      <thead>
                        <tr>
                          <th>Order #</th>
                          <th>Referrer</th>
                          <th>Status</th>
                          <th className="text-right">Date</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detailQuery.data.orders.map((o) => (
                          <tr key={o.id}>
                            <td className="font-mono font-medium text-[#123C32] whitespace-nowrap">{o.order_number}</td>
                            <td>{o.doctor_name || 'Walk-in / Self'}</td>
                            <td><StatusBadge status={o.status} /></td>
                            <td className="text-right font-mono whitespace-nowrap">{new Date(o.ordered_at).toLocaleDateString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#78847D] mb-2">
                  Invoices ({detailQuery.data.invoices.length})
                </h3>
                {detailQuery.data.invoices.length === 0 ? (
                  <p className="text-xs text-[#78847D]">No invoices.</p>
                ) : (
                  <div className="border border-[#E8EDE9] rounded-lg divide-y divide-[#E8EDE9] text-xs">
                    {detailQuery.data.invoices.map((inv) => (
                      <div key={inv.id} className="px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono font-medium text-[#123C32]">{inv.invoice_number}</span>
                          <p className="text-[#78847D] font-mono tabular-nums">Total {inv.total_amount} · Due {inv.due_amount}</p>
                        </div>
                        <StatusBadge status={inv.payment_status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#78847D] mb-2">
                  Diagnostic Reports ({detailQuery.data.reports.length})
                </h3>
                {detailQuery.data.reports.length === 0 ? (
                  <p className="text-xs text-[#78847D]">No reports generated yet.</p>
                ) : (
                  <div className="border border-[#E8EDE9] rounded-lg divide-y divide-[#E8EDE9] text-xs">
                    {detailQuery.data.reports.map((r) => (
                      <div key={r.id} className="px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono font-medium text-[#123C32]">{r.report_number} (v{r.version})</span>
                          <p className="text-[#78847D]">Order {r.order_number}</p>
                        </div>
                        <StatusBadge status={r.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
