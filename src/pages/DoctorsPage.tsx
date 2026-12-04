import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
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
  SearchBar,
  Select,
  StatusBadge,
  TableContainer,
  Textarea,
} from '../components/ui/Primitives';
import { useToast } from '../components/ui/ToastContext';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

interface DoctorRow {
  id: string;
  doctor_code: string;
  full_name: string;
  license_number: string | null;
  specialization: string | null;
  phone: string | null;
  email: string | null;
  chamber_info: string | null;
  referral_notes: string | null;
  commission_enabled: boolean;
  commission_type: 'percentage' | 'fixed' | null;
  commission_value: string | null;
  is_active: boolean;
  referral_order_count: number;
  referred_billed_total: string;
}

export function DoctorsPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DoctorRow | null>(null);

  const [fullName, setFullName] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [chamberInfo, setChamberInfo] = useState('');
  const [referralNotes, setReferralNotes] = useState('');
  const [commissionEnabled, setCommissionEnabled] = useState(false);
  const [commissionType, setCommissionType] = useState<'percentage' | 'fixed'>('percentage');
  const [commissionValue, setCommissionValue] = useState('0');
  const [isActive, setIsActive] = useState(true);

  const doctorsQuery = useQuery({
    queryKey: ['doctors', search],
    queryFn: async () =>
      (await apiRequest<DoctorRow[]>(`/api/v1/doctors?search=${encodeURIComponent(search)}&pageSize=100`)).data,
  });

  const openNew = () => {
    setEditing(null);
    setFullName('');
    setLicenseNumber('');
    setSpecialization('');
    setPhone('');
    setEmail('');
    setChamberInfo('');
    setReferralNotes('');
    setCommissionEnabled(false);
    setCommissionType('percentage');
    setCommissionValue('0');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (d: DoctorRow) => {
    setEditing(d);
    setFullName(d.full_name);
    setLicenseNumber(d.license_number || '');
    setSpecialization(d.specialization || '');
    setPhone(d.phone || '');
    setEmail(d.email || '');
    setChamberInfo(d.chamber_info || '');
    setReferralNotes(d.referral_notes || '');
    setCommissionEnabled(d.commission_enabled);
    setCommissionType(d.commission_type || 'percentage');
    setCommissionValue(d.commission_value || '0');
    setIsActive(d.is_active);
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        fullName,
        licenseNumber,
        specialization,
        phone,
        email,
        chamberInfo,
        referralNotes,
        commissionEnabled,
        commissionType: commissionEnabled ? commissionType : null,
        commissionValue: commissionEnabled ? Number(commissionValue) : null,
        isActive,
      };
      if (editing) {
        return apiRequest(`/api/v1/doctors/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      }
      return apiRequest('/api/v1/doctors', { method: 'POST', body: JSON.stringify(payload) });
    },
    onSuccess: () => {
      notify('success', editing ? 'Doctor profile updated.' : 'Doctor/referrer added.');
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['doctors'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to save doctor.'),
  });

  return (
    <div className="space-y-5">
      <PageToolbar>
        <SearchBar value={search} onChange={setSearch} placeholder="Search doctor code, name, specialization..." />
        {can(PERMISSIONS.DOCTORS_MANAGE) && (
          <Button onClick={openNew}>
            <Plus className="h-4 w-4" />
            Add Doctor / Referrer
          </Button>
        )}
      </PageToolbar>

      {doctorsQuery.isLoading ? (
        <LoadingState message="Loading doctors and referrers..." />
      ) : doctorsQuery.isError ? (
        <ErrorState message={doctorsQuery.error.message} />
      ) : (doctorsQuery.data?.length || 0) === 0 ? (
        <EmptyState
          title="No doctors or referrers recorded"
          description="Add referring physicians to track referrals on orders and reports."
          action={can(PERMISSIONS.DOCTORS_MANAGE) ? <Button onClick={openNew}>Add First Doctor</Button> : undefined}
        />
      ) : (
        <TableContainer>
          <table className="dcms-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Doctor / Referrer</th>
                <th>Contact / Chamber</th>
                <th className="text-right">Referred Orders</th>
                <th className="text-right">Billed Volume</th>
                <th>Status</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {doctorsQuery.data!.map((d) => (
                <tr key={d.id}>
                  <td className="font-mono text-xs font-semibold text-[#123C32] whitespace-nowrap">{d.doctor_code}</td>
                  <td>
                    <div className="font-medium text-[#17251F]">{d.full_name}</div>
                    <div className="text-xs text-[#78847D]">
                      {d.specialization || 'General'} {d.license_number ? `· Reg ${d.license_number}` : ''}
                    </div>
                  </td>
                  <td className="text-xs text-[#78847D]">
                    <div className="text-[#17251F]">{d.phone || '—'}</div>
                    <div>{d.chamber_info || ''}</div>
                  </td>
                  <td className="text-right font-mono tabular-nums text-[#17251F] whitespace-nowrap">{d.referral_order_count}</td>
                  <td className="text-right font-mono tabular-nums text-[#17251F] whitespace-nowrap">{d.referred_billed_total}</td>
                  <td><StatusBadge status={d.is_active ? 'active' : 'inactive'} /></td>
                  <td className="text-right">
                    {can(PERMISSIONS.DOCTORS_MANAGE) && (
                      <ActionCell>
                        <Button size="sm" variant="ghost" onClick={() => openEdit(d)}>
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                      </ActionCell>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableContainer>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Doctor · ${editing.doctor_code}` : 'Add Referring Doctor'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Full Name" required>
              <Input required value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </FormField>
            <FormField label="Registration / License #">
              <Input value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} />
            </FormField>
            <FormField label="Specialization">
              <Input value={specialization} onChange={(e) => setSpecialization(e.target.value)} />
            </FormField>
            <FormField label="Phone">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </FormField>
            <FormField label="Email">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </FormField>
            <FormField label="Chamber / Clinic">
              <Input value={chamberInfo} onChange={(e) => setChamberInfo(e.target.value)} />
            </FormField>
          </div>
          <FormField label="Referral Notes">
            <Textarea rows={2} value={referralNotes} onChange={(e) => setReferralNotes(e.target.value)} />
          </FormField>

          <div className="rounded-lg border border-[#E8EDE9] p-3.5 space-y-3">
            <CheckboxField
              checked={commissionEnabled}
              onChange={setCommissionEnabled}
              className="font-medium"
              label="Enable explicitly configured referral commission rule"
            />
            {commissionEnabled && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Commission Type">
                  <Select value={commissionType} onChange={(e) => setCommissionType(e.target.value as 'percentage' | 'fixed')}>
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed">Fixed Amount</option>
                  </Select>
                </FormField>
                <FormField label="Value">
                  <Input type="number" step="0.01" min={0} value={commissionValue} onChange={(e) => setCommissionValue(e.target.value)} />
                </FormField>
              </div>
            )}
          </div>

          <CheckboxField
            checked={isActive}
            onChange={setIsActive}
            label="Active Referrer"
          />

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saveMutation.isPending}>Save Doctor</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
