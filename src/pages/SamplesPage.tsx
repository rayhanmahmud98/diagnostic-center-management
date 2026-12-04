import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Printer, TestTube2, XCircle } from 'lucide-react';
import { BRAND_IDENTITY } from '../../shared/brand';
import { PERMISSIONS } from '../../shared/permissions';
import {
  ActionCell,
  Button,
  CheckboxField,
  EmptyState,
  ErrorState,
  FormField,
  LoadingState,
  Modal,
  PageToolbar,
  SearchBar,
  Select,
  StatusBadge,
  TableContainer,
  Textarea,
} from '../components/ui/Primitives';
import { useToast } from '../components/ui/ToastContext';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

interface SampleRow {
  id: string;
  sample_code: string;
  order_number: string;
  priority: string;
  patient_code: string;
  patient_name: string;
  gender: string;
  age_years: number | null;
  specimen_type: string;
  status: string;
  collected_at: string | null;
  received_at: string | null;
  rejection_reason: string | null;
  tests: Array<{ id: string; test_name: string; workflow_status: string }>;
}

export function SamplesPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [labelSample, setLabelSample] = useState<SampleRow | null>(null);
  const [rejectTarget, setRejectTarget] = useState<SampleRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [triggerRecollection, setTriggerRecollection] = useState(true);

  const samplesQuery = useQuery({
    queryKey: ['samples', search, statusFilter],
    queryFn: async () =>
      (
        await apiRequest<SampleRow[]>(
          `/api/v1/samples?search=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}`
        )
      ).data,
  });

  const collectMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/v1/samples/${id}/collect`, { method: 'POST' }),
    onSuccess: () => {
      notify('success', 'Sample marked as collected.');
      queryClient.invalidateQueries({ queryKey: ['samples'] });
      queryClient.invalidateQueries({ queryKey: ['lab-queue'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to collect sample.'),
  });

  const receiveMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/v1/samples/${id}/receive`, { method: 'POST' }),
    onSuccess: () => {
      notify('success', 'Sample received by laboratory.');
      queryClient.invalidateQueries({ queryKey: ['samples'] });
      queryClient.invalidateQueries({ queryKey: ['lab-queue'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to receive sample.'),
  });

  const rejectMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/samples/${rejectTarget!.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason, triggerRecollection }),
      }),
    onSuccess: () => {
      notify('success', triggerRecollection ? 'Sample rejected and recollection requested.' : 'Sample rejected.');
      setRejectTarget(null);
      setRejectReason('');
      queryClient.invalidateQueries({ queryKey: ['samples'] });
      queryClient.invalidateQueries({ queryKey: ['lab-queue'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to reject sample.'),
  });

  return (
    <div className="space-y-5">
      <PageToolbar className="sm:justify-start">
        <SearchBar value={search} onChange={setSearch} placeholder="Search sample ID, order #, patient..." />
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-full sm:w-48" aria-label="Filter by sample status">
          <option value="">All Sample States</option>
          <option value="waiting">Waiting Collection</option>
          <option value="recollection_required">Recollection Required</option>
          <option value="collected">Collected</option>
          <option value="received_by_lab">Received by Lab</option>
          <option value="rejected">Rejected</option>
        </Select>
      </PageToolbar>

      {samplesQuery.isLoading ? (
        <LoadingState message="Loading sample collection queue..." />
      ) : samplesQuery.isError ? (
        <ErrorState message={samplesQuery.error.message} onRetry={() => samplesQuery.refetch()} />
      ) : (samplesQuery.data?.length || 0) === 0 ? (
        <EmptyState
          title="No samples in queue"
          description="Specimen records are generated automatically when diagnostic test orders are placed."
        />
      ) : (
        <TableContainer>
          <table className="dcms-table">
            <thead>
              <tr>
                <th>Sample ID</th>
                <th>Patient / Order</th>
                <th>Specimen &amp; Tests</th>
                <th>Priority</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {samplesQuery.data!.map((s) => (
                <tr key={s.id}>
                  <td className="font-mono text-xs font-semibold text-[#123C32] whitespace-nowrap">{s.sample_code}</td>
                  <td>
                    <div className="font-medium text-[#17251F]">{s.patient_name}</div>
                    <div className="text-xs font-mono text-[#78847D]">{s.patient_code} · {s.order_number}</div>
                  </td>
                  <td className="text-xs">
                    <div className="font-medium text-[#17251F]">{s.specimen_type}</div>
                    <div className="text-[#78847D]">{s.tests.map((t) => t.test_name).join(', ')}</div>
                    {s.rejection_reason && (
                      <div className="text-[#D92332] mt-0.5">Rejected: {s.rejection_reason}</div>
                    )}
                  </td>
                  <td><StatusBadge status={s.priority} /></td>
                  <td><StatusBadge status={s.status} /></td>
                  <td className="text-right">
                    <ActionCell>
                      <Button size="sm" variant="ghost" onClick={() => setLabelSample(s)} aria-label={`Print label for ${s.sample_code}`}>
                        <Printer className="h-3.5 w-3.5" />
                        Label
                      </Button>
                      {['waiting', 'recollection_required'].includes(s.status) && can(PERMISSIONS.SAMPLES_COLLECT) && (
                        <Button size="sm" onClick={() => collectMutation.mutate(s.id)} loading={collectMutation.isPending}>
                          <TestTube2 className="h-3.5 w-3.5" />
                          Collect
                        </Button>
                      )}
                      {s.status === 'collected' && can(PERMISSIONS.SAMPLES_RECEIVE) && (
                        <Button size="sm" variant="secondary" onClick={() => receiveMutation.mutate(s.id)} loading={receiveMutation.isPending}>
                          <Check className="h-3.5 w-3.5" />
                          Receive in Lab
                        </Button>
                      )}
                      {['waiting', 'collected', 'received_by_lab'].includes(s.status) && can(PERMISSIONS.SAMPLES_REJECT) && (
                        <Button size="sm" variant="ghost" className="text-[#D92332] hover:bg-[#FDF2F3] hover:text-[#D92332]" onClick={() => setRejectTarget(s)}>
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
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

      {/* Specimen Label Print Modal */}
      <Modal
        open={Boolean(labelSample)}
        onClose={() => setLabelSample(null)}
        title="Specimen Label"
        maxWidth="max-w-sm"
      >
        {labelSample && (
          <div className="space-y-4">
            <div className="print-container rounded-lg border-2 border-dashed border-[#D5DFD9] p-4 font-mono text-xs space-y-1.5">
              <div className="flex items-center justify-between border-b border-[#E8EDE9] pb-1.5 mb-1">
                <span className="font-sans font-bold text-[11px] tracking-wide text-[#123C32]">{BRAND_IDENTITY.businessName}</span>
                <span className="text-[10px] text-[#78847D]">{labelSample.priority.toUpperCase()}</span>
              </div>
              <div className="flex items-center justify-between font-bold text-sm text-[#17251F]">
                <span>{labelSample.sample_code}</span>
              </div>
              <div className="text-[#17251F] font-sans font-semibold text-sm">{labelSample.patient_name}</div>
              <div className="text-[#17251F]">
                {labelSample.patient_code} · {labelSample.gender.toUpperCase()} {labelSample.age_years ?? ''}Y
              </div>
              <div className="text-[#17251F]">Order: {labelSample.order_number}</div>
              <div className="text-[#17251F]">Specimen: {labelSample.specimen_type}</div>
              <div className="text-[11px] text-[#78847D] pt-1 border-t border-[#E8EDE9]">
                {labelSample.tests.map((t) => t.test_name).join(' | ')}
              </div>
            </div>
            <div className="no-print flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setLabelSample(null)}>Close</Button>
              <Button onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                Print Label
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Reject Sample Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Reject Sample · ${rejectTarget?.sample_code || ''}`}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            rejectMutation.mutate();
          }}
          className="space-y-4"
        >
          <FormField label="Rejection Reason" required>
            <Textarea
              rows={3}
              required
              minLength={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Hemolyzed specimen, insufficient volume, unlabeled tube"
            />
          </FormField>
          <CheckboxField
            checked={triggerRecollection}
            onChange={setTriggerRecollection}
            label="Automatically create recollection sample task"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button type="submit" variant="danger" loading={rejectMutation.isPending}>Confirm Rejection</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
