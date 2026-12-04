import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, CheckCircle2, Clock, UserCheck, XCircle } from 'lucide-react';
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
  SearchBar,
  Select,
  StatusBadge,
  TabGroup,
  TableContainer,
  Textarea,
} from '../components/ui/Primitives';
import { useToast } from '../components/ui/ToastContext';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

interface AppointmentRow {
  id: string;
  appointment_code: string;
  patient_id: string;
  patient_code: string;
  patient_name: string;
  patient_phone: string;
  doctor_name: string | null;
  scheduled_at: string;
  duration_minutes: number;
  service_summary: string | null;
  status: string;
  cancellation_reason: string | null;
  visit_id: string | null;
  visit_code: string | null;
  token_number: number | null;
}

interface VisitRow {
  id: string;
  visit_code: string;
  patient_code: string;
  patient_name: string;
  visit_type: string;
  token_number: number;
  status: string;
  appointment_code: string | null;
}

export function AppointmentsPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'appointments' | 'queue'>('appointments');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [bookOpen, setBookOpen] = useState(false);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<AppointmentRow | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [rescheduleTarget, setRescheduleTarget] = useState<AppointmentRow | null>(null);
  const [rescheduleAt, setRescheduleAt] = useState('');

  // Book appointment state
  const [patientId, setPatientId] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('30');
  const [serviceSummary, setServiceSummary] = useState('');
  const [notes, setNotes] = useState('');

  // Walk-in state
  const [walkInPatientId, setWalkInPatientId] = useState('');
  const [walkInNotes, setWalkInNotes] = useState('');

  const apptsQuery = useQuery({
    queryKey: ['appointments', search, statusFilter],
    queryFn: async () =>
      (
        await apiRequest<AppointmentRow[]>(
          `/api/v1/appointments?search=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}`
        )
      ).data,
    enabled: can(PERMISSIONS.APPOINTMENTS_VIEW),
  });

  const visitsQuery = useQuery({
    queryKey: ['visits-today'],
    queryFn: async () => (await apiRequest<VisitRow[]>('/api/v1/appointments/visits')).data,
    enabled: can(PERMISSIONS.VISITS_VIEW),
  });

  const patientsQuery = useQuery({
    queryKey: ['patients-dropdown'],
    queryFn: async () => (await apiRequest<Array<{ id: string; patient_code: string; full_name: string }>>('/api/v1/patients?pageSize=100')).data,
    enabled: bookOpen || walkInOpen,
  });

  const doctorsQuery = useQuery({
    queryKey: ['doctors-dropdown'],
    queryFn: async () => (await apiRequest<Array<{ id: string; full_name: string }>>('/api/v1/doctors?activeOnly=true&pageSize=100')).data,
    enabled: bookOpen,
  });

  const createAppt = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/appointments', {
        method: 'POST',
        body: JSON.stringify({
          patientId,
          doctorId: doctorId || null,
          scheduledAt: new Date(scheduledAt).toISOString(),
          durationMinutes: Number(durationMinutes),
          serviceSummary,
          notes,
        }),
      }),
    onSuccess: () => {
      notify('success', 'Appointment scheduled.');
      setBookOpen(false);
      setPatientId('');
      setServiceSummary('');
      setNotes('');
      queryClient.invalidateQueries({ queryKey: ['appointments'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to book appointment.'),
  });

  const checkInMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/v1/appointments/${id}/check-in`, { method: 'POST' }),
    onSuccess: () => {
      notify('success', 'Patient checked in and assigned queue token.');
      queryClient.invalidateQueries({ queryKey: ['appointments'] });
      queryClient.invalidateQueries({ queryKey: ['visits-today'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Check-in failed.'),
  });

  const cancelMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/appointments/${cancelTarget!.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason }),
      }),
    onSuccess: () => {
      notify('success', 'Appointment cancelled.');
      setCancelTarget(null);
      setCancelReason('');
      queryClient.invalidateQueries({ queryKey: ['appointments'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Cancellation failed.'),
  });

  const rescheduleMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/appointments/${rescheduleTarget!.id}/reschedule`, {
        method: 'POST',
        body: JSON.stringify({
          scheduledAt: new Date(rescheduleAt).toISOString(),
          durationMinutes: rescheduleTarget!.duration_minutes,
        }),
      }),
    onSuccess: () => {
      notify('success', 'Appointment rescheduled.');
      setRescheduleTarget(null);
      queryClient.invalidateQueries({ queryKey: ['appointments'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Reschedule failed.'),
  });

  const walkInMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/appointments/visits/walk-in', {
        method: 'POST',
        body: JSON.stringify({ patientId: walkInPatientId, notes: walkInNotes }),
      }),
    onSuccess: () => {
      notify('success', 'Walk-in visit checked into today’s queue.');
      setWalkInOpen(false);
      setWalkInPatientId('');
      setWalkInNotes('');
      queryClient.invalidateQueries({ queryKey: ['visits-today'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Walk-in registration failed.'),
  });

  const updateVisitStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest(`/api/v1/appointments/visits/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      notify('success', 'Visit queue status updated.');
      queryClient.invalidateQueries({ queryKey: ['visits-today'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Status update failed.'),
  });

  return (
    <div className="space-y-5">
      <PageToolbar>
        <TabGroup
          tabs={[
            { id: 'appointments', label: 'Appointments' },
            { id: 'queue', label: "Today's Visit Queue" },
          ]}
          value={tab}
          onChange={setTab}
        />

        <div className="flex flex-wrap items-center gap-2">
          {can(PERMISSIONS.VISITS_MANAGE) && (
            <Button variant="secondary" onClick={() => setWalkInOpen(true)}>
              <UserCheck className="h-4 w-4" />
              Walk-in Check-In
            </Button>
          )}
          {can(PERMISSIONS.APPOINTMENTS_MANAGE) && (
            <Button onClick={() => setBookOpen(true)}>
              <CalendarPlus className="h-4 w-4" />
              Book Appointment
            </Button>
          )}
        </div>
      </PageToolbar>

      {tab === 'appointments' ? (
        <>
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
            <SearchBar value={search} onChange={setSearch} placeholder="Search appointment #, patient, phone..." />
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-full sm:w-44" aria-label="Filter appointments by status">
              <option value="">All Statuses</option>
              <option value="scheduled">Scheduled</option>
              <option value="checked_in">Checked In</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </div>

          {apptsQuery.isLoading ? (
            <LoadingState message="Loading appointments..." />
          ) : apptsQuery.isError ? (
            <ErrorState message={apptsQuery.error.message} onRetry={() => apptsQuery.refetch()} />
          ) : (apptsQuery.data?.length || 0) === 0 ? (
            <EmptyState
              title="No appointments found"
              description="Book a patient appointment or check in a walk-in patient."
            />
          ) : (
            <TableContainer>
              <table className="dcms-table">
                <thead>
                  <tr>
                    <th>Appointment #</th>
                    <th>Patient</th>
                    <th>Scheduled Time</th>
                    <th>Service / Referrer</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {apptsQuery.data!.map((a) => (
                    <tr key={a.id}>
                      <td className="font-mono text-xs font-medium text-[#123C32] whitespace-nowrap">{a.appointment_code}</td>
                      <td>
                        <div className="font-medium text-[#17251F]">{a.patient_name}</div>
                        <div className="text-xs font-mono text-[#78847D]">{a.patient_code} · {a.patient_phone}</div>
                      </td>
                      <td className="font-mono text-xs text-[#17251F] tabular-nums whitespace-nowrap">
                        {new Date(a.scheduled_at).toLocaleString()} ({a.duration_minutes}m)
                      </td>
                      <td className="text-xs text-[#78847D]">
                        <div className="text-[#17251F]">{a.service_summary || 'General Diagnostics'}</div>
                        {a.doctor_name && <div>Ref: {a.doctor_name}</div>}
                      </td>
                      <td>
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={a.status} />
                          {a.token_number && (
                            <span className="font-mono text-xs text-[#16834B] whitespace-nowrap">Token #{a.token_number}</span>
                          )}
                        </div>
                      </td>
                      <td className="text-right">
                        <ActionCell>
                          {a.status === 'scheduled' && can(PERMISSIONS.VISITS_MANAGE) && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => checkInMutation.mutate(a.id)}
                              loading={checkInMutation.isPending}
                            >
                              Check In
                            </Button>
                          )}
                          {a.status === 'scheduled' && can(PERMISSIONS.APPOINTMENTS_MANAGE) && (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Reschedule ${a.appointment_code}`}
                                onClick={() => {
                                  setRescheduleTarget(a);
                                  setRescheduleAt(new Date(a.scheduled_at).toISOString().slice(0, 16));
                                }}
                              >
                                <Clock className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Cancel ${a.appointment_code}`}
                                className="text-[#D92332] hover:bg-[#FDF2F3]"
                                onClick={() => setCancelTarget(a)}
                              >
                                <XCircle className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          )}
                        </ActionCell>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableContainer>
          )}
        </>
      ) : (
        <>
          {visitsQuery.isLoading ? (
            <LoadingState message="Loading today's queue..." />
          ) : visitsQuery.isError ? (
            <ErrorState message={visitsQuery.error.message} />
          ) : (visitsQuery.data?.length || 0) === 0 ? (
            <EmptyState
              title="Queue is empty today"
              description="Check in a scheduled appointment or register a walk-in visit to generate a queue token."
            />
          ) : (
            <TableContainer>
              <table className="dcms-table">
                <thead>
                  <tr>
                    <th>Token</th>
                    <th>Visit #</th>
                    <th>Patient</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th className="text-right">Queue Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visitsQuery.data!.map((v) => (
                    <tr key={v.id}>
                      <td className="font-mono text-base font-bold text-[#16834B] whitespace-nowrap">
                        #{String(v.token_number).padStart(3, '0')}
                      </td>
                      <td className="font-mono text-xs text-[#123C32] whitespace-nowrap">{v.visit_code}</td>
                      <td>
                        <div className="font-medium text-[#17251F]">{v.patient_name}</div>
                        <div className="text-xs font-mono text-[#78847D]">{v.patient_code}</div>
                      </td>
                      <td className="text-xs capitalize text-[#78847D] whitespace-nowrap">{v.visit_type.replace('_', ' ')}</td>
                      <td><StatusBadge status={v.status} /></td>
                      <td className="text-right">
                        {can(PERMISSIONS.VISITS_MANAGE) && (
                          <ActionCell>
                            {v.status === 'waiting' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => updateVisitStatus.mutate({ id: v.id, status: 'in_progress' })}
                              >
                                Start
                              </Button>
                            )}
                            {['waiting', 'in_progress'].includes(v.status) && (
                              <Button
                                size="sm"
                                onClick={() => updateVisitStatus.mutate({ id: v.id, status: 'completed' })}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Complete
                              </Button>
                            )}
                          </ActionCell>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableContainer>
          )}
        </>
      )}

      {/* Book Appointment Modal */}
      <Modal open={bookOpen} onClose={() => setBookOpen(false)} title="Book Patient Appointment">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createAppt.mutate();
          }}
          className="space-y-4"
        >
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Scheduled Date & Time" required>
              <Input type="datetime-local" required value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
            </FormField>
            <FormField label="Duration (minutes)" required>
              <Input type="number" min={10} max={240} required value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} />
            </FormField>
          </div>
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
          <FormField label="Requested Service / Tests Summary">
            <Input value={serviceSummary} onChange={(e) => setServiceSummary(e.target.value)} placeholder="e.g. Fasting Lipid Profile + CBC" />
          </FormField>
          <FormField label="Notes">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setBookOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createAppt.isPending}>Book Appointment</Button>
          </div>
        </form>
      </Modal>

      {/* Walk-in Modal */}
      <Modal open={walkInOpen} onClose={() => setWalkInOpen(false)} title="Walk-In Visit Check-In" maxWidth="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            walkInMutation.mutate();
          }}
          className="space-y-4"
        >
          <FormField label="Patient" required>
            <Select required value={walkInPatientId} onChange={(e) => setWalkInPatientId(e.target.value)}>
              <option value="">Select patient...</option>
              {(patientsQuery.data || []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} ({p.patient_code})
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Notes">
            <Textarea rows={2} value={walkInNotes} onChange={(e) => setWalkInNotes(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setWalkInOpen(false)}>Cancel</Button>
            <Button type="submit" loading={walkInMutation.isPending}>Assign Queue Token</Button>
          </div>
        </form>
      </Modal>

      {/* Reschedule Modal */}
      <Modal
        open={Boolean(rescheduleTarget)}
        onClose={() => setRescheduleTarget(null)}
        title={`Reschedule ${rescheduleTarget?.appointment_code || ''}`}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            rescheduleMutation.mutate();
          }}
          className="space-y-4"
        >
          <FormField label="New Date & Time" required>
            <Input type="datetime-local" required value={rescheduleAt} onChange={(e) => setRescheduleAt(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRescheduleTarget(null)}>Cancel</Button>
            <Button type="submit" loading={rescheduleMutation.isPending}>Confirm Reschedule</Button>
          </div>
        </form>
      </Modal>

      {/* Cancel Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title={`Cancel ${cancelTarget?.appointment_code || ''}`}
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
            <Button type="button" variant="secondary" onClick={() => setCancelTarget(null)}>Back</Button>
            <Button type="submit" variant="danger" loading={cancelMutation.isPending}>Cancel Appointment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
