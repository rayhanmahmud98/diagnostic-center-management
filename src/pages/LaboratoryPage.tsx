import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FlaskConical, Play, UserPlus } from 'lucide-react';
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
  Select,
  StatusBadge,
  TableContainer,
  Textarea,
} from '../components/ui/Primitives';
import { useToast } from '../components/ui/ToastContext';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

interface LabQueueItem {
  id: string;
  order_id: string;
  order_number: string;
  priority: string;
  patient_code: string;
  patient_name: string;
  test_code: string;
  test_name_snapshot: string;
  specimen_type_snapshot: string;
  workflow_status: string;
  result_type: 'numeric' | 'text' | 'qualitative' | 'positive_negative';
  unit: string | null;
  ref_range_low: string | null;
  ref_range_high: string | null;
  ref_range_text: string | null;
  critical_low: string | null;
  critical_high: string | null;
  qualitative_options: string[];
  assigned_technician_id: string | null;
  assigned_technician_name: string | null;
  latest_sample_code: string | null;
  latest_sample_status: string | null;
  numeric_value: string | null;
  text_value: string | null;
  result_flag: string | null;
  is_critical: boolean | null;
  result_status: string | null;
  result_remarks: string | null;
  result_rejection_reason: string | null;
}

export function LaboratoryPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState('');
  const [assignTarget, setAssignTarget] = useState<LabQueueItem | null>(null);
  const [techId, setTechId] = useState('');

  const [resultTarget, setResultTarget] = useState<LabQueueItem | null>(null);
  const [numericValue, setNumericValue] = useState('');
  const [textValue, setTextValue] = useState('');
  const [flag, setFlag] = useState('normal');
  const [isCritical, setIsCritical] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [submitForVerification, setSubmitForVerification] = useState(() => can(PERMISSIONS.RESULTS_SUBMIT));

  const queueQuery = useQuery({
    queryKey: ['lab-queue', statusFilter],
    queryFn: async () =>
      (await apiRequest<LabQueueItem[]>(`/api/v1/samples/lab-queue?status=${encodeURIComponent(statusFilter)}`)).data,
  });

  const staffQuery = useQuery({
    queryKey: ['staff-for-lab'],
    queryFn: async () => (await apiRequest<Array<{ id: string; full_name: string; department: string }>>('/api/v1/staff?pageSize=100')).data,
    enabled: Boolean(assignTarget) && can(PERMISSIONS.LAB_ASSIGN),
  });

  const assignMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/samples/lab-items/${assignTarget!.id}/assign`, {
        method: 'POST',
        body: JSON.stringify({ technicianId: techId }),
      }),
    onSuccess: () => {
      notify('success', 'Technician assigned.');
      setAssignTarget(null);
      queryClient.invalidateQueries({ queryKey: ['lab-queue'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Assignment failed.'),
  });

  const startProcessing = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/v1/samples/lab-items/${id}/start-processing`, { method: 'POST' }),
    onSuccess: () => {
      notify('success', 'Processing started.');
      queryClient.invalidateQueries({ queryKey: ['lab-queue'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Cannot start processing.'),
  });

  const saveResultMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/results/order-items/${resultTarget!.id}`, {
        method: 'POST',
        body: JSON.stringify({
          numericValue: resultTarget!.result_type === 'numeric' ? Number(numericValue) : null,
          textValue: resultTarget!.result_type !== 'numeric' ? textValue : null,
          flag: resultTarget!.result_type === 'numeric' ? undefined : flag,
          isCritical: resultTarget!.result_type === 'numeric' ? undefined : isCritical,
          remarks,
          submitForVerification: can(PERMISSIONS.RESULTS_SUBMIT) ? submitForVerification : false,
        }),
      }),
    onSuccess: () => {
      const submitted = can(PERMISSIONS.RESULTS_SUBMIT) && submitForVerification;
      notify('success', submitted ? 'Result submitted for verification.' : 'Draft result saved.');
      setResultTarget(null);
      queryClient.invalidateQueries({ queryKey: ['lab-queue'] });
      queryClient.invalidateQueries({ queryKey: ['verification-queue'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Failed to save result.'),
  });

  const openResultModal = (item: LabQueueItem) => {
    setResultTarget(item);
    setNumericValue(item.numeric_value || '');
    setTextValue(item.text_value || (item.result_type === 'positive_negative' ? 'Negative' : ''));
    setFlag(item.result_flag || 'normal');
    setIsCritical(Boolean(item.is_critical));
    setRemarks(item.result_remarks || '');
    setSubmitForVerification(can(PERMISSIONS.RESULTS_SUBMIT));
  };

  return (
    <div className="space-y-5">
      <PageToolbar>
        <p className="text-sm text-[#78847D]">
          Process received laboratory specimens, assign technicians, and enter diagnostic results.
        </p>
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="w-full sm:w-56 shrink-0"
          aria-label="Filter by workflow stage"
        >
          <option value="">All Workflow Stages</option>
          <option value="sample_received">Sample Received</option>
          <option value="processing">Processing</option>
          <option value="result_entered">Result Drafted</option>
          <option value="result_submitted">Submitted for Verification</option>
          <option value="rejected">Rejected (Needs Correction)</option>
          <option value="verified">Verified</option>
          <option value="released">Released</option>
        </Select>
      </PageToolbar>

      {queueQuery.isLoading ? (
        <LoadingState message="Loading laboratory work queue..." />
      ) : queueQuery.isError ? (
        <ErrorState message={queueQuery.error.message} onRetry={() => queueQuery.refetch()} />
      ) : (queueQuery.data?.length || 0) === 0 ? (
        <EmptyState
          title="No tests in laboratory queue"
          description="Ordered tests will appear here as soon as orders are created and samples are collected."
        />
      ) : (
        <TableContainer>
          <table className="dcms-table">
            <thead>
              <tr>
                <th>Order / Sample</th>
                <th>Patient</th>
                <th>Test</th>
                <th>Technician</th>
                <th>Stage</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {queueQuery.data!.map((item) => (
                <tr key={item.id}>
                  <td className="whitespace-nowrap">
                    <div className="font-mono text-xs font-medium text-[#123C32]">{item.order_number}</div>
                    <div className="text-xs font-mono text-[#78847D]">
                      {item.latest_sample_code || 'No sample'}
                    </div>
                  </td>
                  <td>
                    <div className="font-medium text-[#17251F]">{item.patient_name}</div>
                    <div className="text-xs font-mono text-[#78847D]">{item.patient_code}</div>
                  </td>
                  <td>
                    <div className="font-medium text-[#17251F]">
                      <span className="font-mono text-xs text-[#78847D] mr-1.5">{item.test_code}</span>
                      {item.test_name_snapshot}
                    </div>
                    {item.result_rejection_reason && (
                      <div className="text-xs text-[#D92332] mt-0.5">
                        Verifier note: {item.result_rejection_reason}
                      </div>
                    )}
                  </td>
                  <td className="text-xs text-[#78847D]">
                    {item.assigned_technician_name || 'Unassigned'}
                  </td>
                  <td>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={item.priority} />
                      <StatusBadge status={item.workflow_status} />
                    </div>
                  </td>
                  <td className="text-right">
                    <ActionCell>
                      {can(PERMISSIONS.LAB_ASSIGN) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setAssignTarget(item);
                            setTechId(item.assigned_technician_id || '');
                          }}
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          Assign
                        </Button>
                      )}
                      {item.workflow_status === 'sample_received' && can(PERMISSIONS.LAB_PROCESS) && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => startProcessing.mutate(item.id)}
                          loading={startProcessing.isPending}
                        >
                          <Play className="h-3.5 w-3.5" />
                          Start
                        </Button>
                      )}
                      {['sample_received', 'processing', 'result_entered', 'rejected'].includes(item.workflow_status) &&
                        can(PERMISSIONS.RESULTS_ENTER) && (
                          <Button size="sm" onClick={() => openResultModal(item)}>
                            <FlaskConical className="h-3.5 w-3.5" />
                            Enter Result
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

      {/* Assign Technician Modal */}
      <Modal
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title={`Assign Technician · ${assignTarget?.test_name_snapshot || ''}`}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            assignMutation.mutate();
          }}
          className="space-y-4"
        >
          <FormField label="Laboratory Technician" required>
            <Select required value={techId} onChange={(e) => setTechId(e.target.value)}>
              <option value="">Select staff member...</option>
              {(staffQuery.data || []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name} ({s.department})
                </option>
              ))}
            </Select>
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAssignTarget(null)}>Cancel</Button>
            <Button type="submit" loading={assignMutation.isPending}>Assign</Button>
          </div>
        </form>
      </Modal>

      {/* Result Entry Modal */}
      <Modal
        open={Boolean(resultTarget)}
        onClose={() => setResultTarget(null)}
        title={resultTarget ? `Enter Result · ${resultTarget.test_name_snapshot}` : 'Enter Result'}
        subtitle={
          resultTarget
            ? `${resultTarget.patient_name} (${resultTarget.patient_code}) · Order ${resultTarget.order_number}`
            : undefined
        }
        maxWidth="max-w-lg"
      >
        {resultTarget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveResultMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="rounded-lg border border-[#E8EDE9] bg-[#F7F9F8] px-3 py-2 text-xs text-[#78847D] flex flex-wrap gap-3">
              <span>Type: <strong className="uppercase text-[#17251F]">{resultTarget.result_type}</strong></span>
              {resultTarget.unit && <span>Unit: <strong className="font-mono text-[#17251F]">{resultTarget.unit}</strong></span>}
              <span>
                Ref Range:{' '}
                <strong className="font-mono text-[#17251F]">
                  {resultTarget.ref_range_text ||
                    (resultTarget.ref_range_low != null && resultTarget.ref_range_high != null
                      ? `${resultTarget.ref_range_low} – ${resultTarget.ref_range_high}`
                      : 'Not configured')}
                </strong>
              </span>
            </div>

            {resultTarget.result_type === 'numeric' ? (
              <FormField label={`Numeric Value ${resultTarget.unit ? `(${resultTarget.unit})` : ''}`} required>
                <Input
                  type="number"
                  step="any"
                  required
                  value={numericValue}
                  onChange={(e) => setNumericValue(e.target.value)}
                />
              </FormField>
            ) : resultTarget.result_type === 'positive_negative' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Result" required>
                  <Select value={textValue} onChange={(e) => setTextValue(e.target.value)}>
                    <option value="Negative">Negative</option>
                    <option value="Positive">Positive</option>
                    <option value="Equivocal">Equivocal</option>
                  </Select>
                </FormField>
                <FormField label="Flag">
                  <Select value={flag} onChange={(e) => setFlag(e.target.value)}>
                    <option value="negative">Negative</option>
                    <option value="positive">Positive</option>
                    <option value="abnormal">Abnormal</option>
                    <option value="critical">Critical</option>
                  </Select>
                </FormField>
              </div>
            ) : resultTarget.result_type === 'qualitative' && resultTarget.qualitative_options?.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Observation" required>
                  <Select required value={textValue} onChange={(e) => setTextValue(e.target.value)}>
                    <option value="">Select value...</option>
                    {resultTarget.qualitative_options.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Interpretation Flag">
                  <Select value={flag} onChange={(e) => setFlag(e.target.value)}>
                    <option value="normal">Normal</option>
                    <option value="abnormal">Abnormal</option>
                    <option value="critical">Critical</option>
                  </Select>
                </FormField>
              </div>
            ) : (
              <>
                <FormField label="Result Findings" required>
                  <Textarea rows={4} required value={textValue} onChange={(e) => setTextValue(e.target.value)} />
                </FormField>
                <FormField label="Flag">
                  <Select value={flag} onChange={(e) => setFlag(e.target.value)}>
                    <option value="normal">Normal</option>
                    <option value="abnormal">Abnormal</option>
                    <option value="critical">Critical</option>
                  </Select>
                </FormField>
              </>
            )}

            {resultTarget.result_type !== 'numeric' && (
              <CheckboxField
                checked={isCritical}
                onChange={setIsCritical}
                tone="danger"
                className="text-xs"
                label="Mark as Critical Alert Value"
              />
            )}

            <FormField label="Technical Remarks">
              <Textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            </FormField>

            {can(PERMISSIONS.RESULTS_SUBMIT) && (
              <CheckboxField
                checked={submitForVerification}
                onChange={setSubmitForVerification}
                label="Submit immediately for clinical verification"
              />
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setResultTarget(null)}>Cancel</Button>
              <Button type="submit" loading={saveResultMutation.isPending}>
                {submitForVerification ? 'Save & Submit' : 'Save Draft'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
