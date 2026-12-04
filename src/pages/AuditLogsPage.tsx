import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageToolbar,
  PaginationControls,
  SearchBar,
  Select,
  TableContainer,
} from '../components/ui/Primitives';
import { apiRequest } from '../lib/api';

interface AuditRow {
  id: number;
  actor_username: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  ip_address: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export function AuditLogsPage() {
  const [search, setSearch] = useState('');
  const [entityType, setEntityType] = useState('');
  const [page, setPage] = useState(1);

  const logsQuery = useQuery({
    queryKey: ['audit-logs', page, search, entityType],
    queryFn: async () =>
      apiRequest<AuditRow[]>(
        `/api/v1/admin/audit-logs?page=${page}&pageSize=30&search=${encodeURIComponent(search)}&entityType=${encodeURIComponent(entityType)}`
      ),
  });

  const rows = logsQuery.data?.data || [];
  const meta = logsQuery.data?.meta;

  return (
    <div className="space-y-5">
      <PageToolbar className="sm:justify-start">
        <SearchBar
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search actor, action, or entity ID..."
        />
        <Select
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            setPage(1);
          }}
          className="w-full sm:w-48"
          aria-label="Filter by entity type"
        >
          <option value="">All Entity Types</option>
          <option value="session">Session / Auth</option>
          <option value="user">User / RBAC</option>
          <option value="patient">Patient</option>
          <option value="test_order">Test Order</option>
          <option value="payment">Payment</option>
          <option value="refund">Refund</option>
          <option value="test_result">Test Result</option>
          <option value="report">Report</option>
          <option value="inventory_item">Inventory</option>
          <option value="expense">Expense</option>
          <option value="system_settings">Settings</option>
          <option value="backup_run">Backups</option>
        </Select>
      </PageToolbar>

      {logsQuery.isLoading ? (
        <LoadingState message="Loading append-only audit trail..." />
      ) : logsQuery.isError ? (
        <ErrorState message={logsQuery.error.message} />
      ) : rows.length === 0 ? (
        <EmptyState title="No audit events" description="Security and operational audit events appear here automatically." />
      ) : (
        <TableContainer
          footer={
            meta && (
              <PaginationControls
                page={meta.page || 1}
                totalPages={meta.totalPages || 1}
                total={meta.total || rows.length}
                onPageChange={setPage}
              />
            )
          }
        >
          <table className="dcms-table dcms-table--compact text-xs">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Entity</th>
                <th>IP</th>
                <th>Context</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="font-mono text-[#78847D] whitespace-nowrap">
                    {new Date(row.created_at).toLocaleString()}
                  </td>
                  <td className="font-medium text-[#17251F] whitespace-nowrap">{row.actor_username || 'system'}</td>
                  <td className="font-mono text-[#123C32] whitespace-nowrap">{row.action}</td>
                  <td className="whitespace-nowrap">
                    <span className="font-mono text-[#17251F]">{row.entity_type}</span>
                    {row.entity_id && <span className="text-[#78847D] ml-1 font-mono">{row.entity_id.slice(0, 8)}</span>}
                  </td>
                  <td className="font-mono text-[#78847D] whitespace-nowrap">{row.ip_address || '—'}</td>
                  <td className="font-mono text-[11px] text-[#78847D] max-w-xs truncate">
                    {JSON.stringify(row.metadata)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableContainer>
      )}
    </div>
  );
}
