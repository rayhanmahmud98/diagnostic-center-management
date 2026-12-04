import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DatabaseBackup, Save } from 'lucide-react';
import { PERMISSIONS } from '../../shared/permissions';
import type { SystemSettingsMap } from '../../shared/types';
import { Button, ErrorState, FormField, Input, LoadingState, StatusBadge, Textarea } from '../components/ui/Primitives';
import { useToast } from '../components/ui/ToastContext';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

interface BackupsStatus {
  backupsDir: string;
  autoBackupEnabled: boolean;
  autoBackupHour: number;
  minBackupFreeBytes: number;
  freeBytes: number | null;
  restoreCommandTemplate: string;
  runs: Array<{
    id: string;
    filename: string;
    size_bytes: string | null;
    status: string;
    trigger_type: string;
    triggered_by_username: string | null;
    error_message: string | null;
    started_at: string;
    completed_at: string | null;
  }>;
}

export function SettingsBackupsPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [formState, setFormState] = useState<SystemSettingsMap | null>(null);

  const settingsQuery = useQuery({
    queryKey: ['system-settings'],
    queryFn: async () => (await apiRequest<SystemSettingsMap>('/api/v1/admin/settings')).data,
    enabled: can(PERMISSIONS.SETTINGS_VIEW),
  });

  const backupsQuery = useQuery({
    queryKey: ['backups-status'],
    queryFn: async () => (await apiRequest<BackupsStatus>('/api/v1/admin/backups')).data,
    enabled: can(PERMISSIONS.BACKUPS_VIEW),
  });

  useEffect(() => {
    if (settingsQuery.data) {
      setFormState(settingsQuery.data);
    }
  }, [settingsQuery.data]);

  const saveSettings = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(formState),
      }),
    onSuccess: () => {
      notify('success', 'System settings updated.');
      queryClient.invalidateQueries({ queryKey: ['system-settings'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to save settings.'),
  });

  const runBackup = useMutation({
    mutationFn: () => apiRequest('/api/v1/admin/backups/run', { method: 'POST' }),
    onSuccess: () => {
      notify('success', 'PostgreSQL backup completed and verified.');
      queryClient.invalidateQueries({ queryKey: ['backups-status'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Backup failed.'),
  });

  if (settingsQuery.isLoading && backupsQuery.isLoading) {
    return <LoadingState message="Loading configuration and operational status..." />;
  }

  return (
    <div className="space-y-6">
      {can(PERMISSIONS.SETTINGS_VIEW) && formState && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveSettings.mutate();
          }}
          className="dcms-card p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8EDE9] pb-3">
            <div>
              <h2 className="text-base font-semibold text-[#17251F]">Cardiac Care Center Configuration</h2>
              <p className="text-xs text-[#78847D]">Branding, numbering prefixes, currency, and alert preferences.</p>
            </div>
            {can(PERMISSIONS.SETTINGS_MANAGE) && (
              <Button type="submit" loading={saveSettings.isPending}>
                <Save className="h-4 w-4" />
                Save Settings
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <FormField label="Center Name" required>
              <Input
                value={formState.center_name}
                onChange={(e) => setFormState({ ...formState, center_name: e.target.value })}
                disabled={!can(PERMISSIONS.SETTINGS_MANAGE)}
              />
            </FormField>
            <FormField label="Tagline">
              <Input
                value={formState.center_tagline}
                onChange={(e) => setFormState({ ...formState, center_tagline: e.target.value })}
                disabled={!can(PERMISSIONS.SETTINGS_MANAGE)}
              />
            </FormField>
            <FormField label="Phone">
              <Input
                value={formState.center_phone}
                onChange={(e) => setFormState({ ...formState, center_phone: e.target.value })}
                disabled={!can(PERMISSIONS.SETTINGS_MANAGE)}
              />
            </FormField>
            <FormField label="Email">
              <Input
                value={formState.center_email}
                onChange={(e) => setFormState({ ...formState, center_email: e.target.value })}
                disabled={!can(PERMISSIONS.SETTINGS_MANAGE)}
              />
            </FormField>
            <FormField label="Address">
              <Input
                value={formState.center_address}
                onChange={(e) => setFormState({ ...formState, center_address: e.target.value })}
                disabled={!can(PERMISSIONS.SETTINGS_MANAGE)}
              />
            </FormField>
            <FormField label="Website">
              <Input
                value={formState.center_website}
                onChange={(e) => setFormState({ ...formState, center_website: e.target.value })}
                disabled={!can(PERMISSIONS.SETTINGS_MANAGE)}
              />
            </FormField>
            <FormField label="Currency Code">
              <Input
                value={formState.currency_code}
                onChange={(e) => setFormState({ ...formState, currency_code: e.target.value })}
                disabled={!can(PERMISSIONS.SETTINGS_MANAGE)}
              />
            </FormField>
            <FormField label="Currency Symbol">
              <Input
                value={formState.currency_symbol}
                onChange={(e) => setFormState({ ...formState, currency_symbol: e.target.value })}
                disabled={!can(PERMISSIONS.SETTINGS_MANAGE)}
              />
            </FormField>
            <FormField label="Timezone">
              <Input
                value={formState.timezone}
                onChange={(e) => setFormState({ ...formState, timezone: e.target.value })}
                disabled={!can(PERMISSIONS.SETTINGS_MANAGE)}
              />
            </FormField>
            <FormField label="Patient ID Prefix">
              <Input
                value={formState.patient_id_prefix}
                onChange={(e) => setFormState({ ...formState, patient_id_prefix: e.target.value })}
                disabled={!can(PERMISSIONS.SETTINGS_MANAGE)}
              />
            </FormField>
            <FormField label="Invoice Prefix">
              <Input
                value={formState.invoice_prefix}
                onChange={(e) => setFormState({ ...formState, invoice_prefix: e.target.value })}
                disabled={!can(PERMISSIONS.SETTINGS_MANAGE)}
              />
            </FormField>
            <FormField label="Order Prefix">
              <Input
                value={formState.order_prefix}
                onChange={(e) => setFormState({ ...formState, order_prefix: e.target.value })}
                disabled={!can(PERMISSIONS.SETTINGS_MANAGE)}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Report Footer Note">
              <Textarea
                rows={2}
                value={formState.report_footer_note}
                onChange={(e) => setFormState({ ...formState, report_footer_note: e.target.value })}
                disabled={!can(PERMISSIONS.SETTINGS_MANAGE)}
              />
            </FormField>
            <FormField label="Invoice Footer Note">
              <Textarea
                rows={2}
                value={formState.invoice_footer_note}
                onChange={(e) => setFormState({ ...formState, invoice_footer_note: e.target.value })}
                disabled={!can(PERMISSIONS.SETTINGS_MANAGE)}
              />
            </FormField>
          </div>
        </form>
      )}

      {can(PERMISSIONS.BACKUPS_VIEW) && (
        <div className="dcms-card p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8EDE9] pb-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#17251F]">PostgreSQL Backup & Restore Operations</h2>
              <p className="text-xs text-[#78847D]">
                Backup Directory: <span className="font-mono break-all">{backupsQuery.data?.backupsDir}</span>
                {backupsQuery.data?.freeBytes != null && (
                  <> · Free Space: <span className="font-mono whitespace-nowrap">{Math.round(backupsQuery.data.freeBytes / (1024 * 1024))} MB</span></>
                )}
              </p>
            </div>
            {can(PERMISSIONS.BACKUPS_MANAGE) && (
              <Button onClick={() => runBackup.mutate()} loading={runBackup.isPending}>
                <DatabaseBackup className="h-4 w-4" />
                Run pg_dump Backup
              </Button>
            )}
          </div>

          {backupsQuery.isError ? (
            <ErrorState message={backupsQuery.error.message} />
          ) : (
            <>
              <div className="rounded-lg border border-[#E8EDE9] bg-[#F7F9F8] p-3 text-xs space-y-1">
                <p className="font-semibold text-[#123C32]">Verified Restore Command (Destructive — Admin CLI Only):</p>
                <code className="block font-mono text-[11px] text-[#17251F] break-all">
                  {backupsQuery.data?.restoreCommandTemplate}
                </code>
              </div>

              <div className="border border-[#E8EDE9] rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="dcms-table dcms-table--compact text-xs">
                    <thead>
                      <tr>
                        <th>Backup File</th>
                        <th>Status</th>
                        <th>Size</th>
                        <th>Started</th>
                        <th>Triggered By</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(backupsQuery.data?.runs || []).length === 0 ? (
                        <tr><td colSpan={5} className="px-3 py-6 text-center text-[#78847D]">No backups recorded yet.</td></tr>
                      ) : (
                        backupsQuery.data!.runs.map((r) => (
                          <tr key={r.id}>
                            <td className="font-mono whitespace-nowrap">{r.filename}</td>
                            <td>
                              <div className="flex flex-wrap items-center gap-2">
                                <StatusBadge status={r.status} />
                                {r.error_message && <span className="text-[#D92332]">{r.error_message}</span>}
                              </div>
                            </td>
                            <td className="font-mono whitespace-nowrap">{r.size_bytes ? `${Math.round(Number(r.size_bytes) / 1024)} KB` : '—'}</td>
                            <td className="font-mono text-[#78847D] whitespace-nowrap">{new Date(r.started_at).toLocaleString()}</td>
                            <td className="whitespace-nowrap">{r.triggered_by_username || r.trigger_type}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
