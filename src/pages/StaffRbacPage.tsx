import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Shield, UserPlus } from 'lucide-react';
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
  TabGroup,
  TableContainer,
} from '../components/ui/Primitives';
import { useToast } from '../components/ui/ToastContext';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

interface StaffRow {
  id: string;
  user_id: string | null;
  employee_id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  department: string;
  designation: string;
  employment_status: string;
  username: string | null;
  user_is_active: boolean | null;
  roles: Array<{ id: string; code: string; name: string }>;
}

interface RoleRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_system: boolean;
  permission_ids: string[];
}

interface PermissionRow {
  id: string;
  code: string;
  module: string;
  description: string;
}

export function StaffRbacPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'staff' | 'roles'>('staff');
  const [search, setSearch] = useState('');

  // Create staff modal
  const [staffOpen, setStaffOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [department, setDepartment] = useState('Laboratory');
  const [designation, setDesignation] = useState('Lab Technician');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [createAccount, setCreateAccount] = useState(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [roleId, setRoleId] = useState('');

  // Manage user modal
  const [userTarget, setUserTarget] = useState<StaffRow | null>(null);
  const [editActive, setEditActive] = useState(true);
  const [editRoleIds, setEditRoleIds] = useState<string[]>([]);
  const [resetPw, setResetPw] = useState('');

  // Role permissions editor
  const [selectedRole, setSelectedRole] = useState<RoleRow | null>(null);
  const [rolePermIds, setRolePermIds] = useState<string[]>([]);

  const staffQuery = useQuery({
    queryKey: ['staff-list', search],
    queryFn: async () => (await apiRequest<StaffRow[]>(`/api/v1/staff?search=${encodeURIComponent(search)}&pageSize=100`)).data,
    enabled: can(PERMISSIONS.STAFF_VIEW),
  });

  const rolesQuery = useQuery({
    queryKey: ['roles-matrix'],
    queryFn: async () =>
      (await apiRequest<{ roles: RoleRow[]; permissions: PermissionRow[] }>('/api/v1/staff/roles')).data,
    enabled: can([PERMISSIONS.ROLES_MANAGE, PERMISSIONS.USERS_MANAGE, PERMISSIONS.STAFF_MANAGE]),
  });

  const createStaffMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/staff', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          department,
          designation,
          phone,
          email,
          createAccount,
          username: createAccount ? username : undefined,
          password: createAccount ? password : undefined,
          roleIds: createAccount && roleId ? [roleId] : undefined,
        }),
      }),
    onSuccess: () => {
      notify('success', 'Staff member created.');
      setStaffOpen(false);
      setFullName('');
      setUsername('');
      setPassword('');
      queryClient.invalidateQueries({ queryKey: ['staff-list'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to create staff.'),
  });

  const updateUserMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/staff/users/${userTarget!.user_id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          isActive: editActive,
          roleIds: editRoleIds,
          resetPassword: resetPw.trim() ? resetPw : undefined,
        }),
      }),
    onSuccess: () => {
      notify('success', 'User account updated.');
      setUserTarget(null);
      setResetPw('');
      queryClient.invalidateQueries({ queryKey: ['staff-list'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to update user.'),
  });

  const saveRolePermsMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/staff/roles/${selectedRole!.id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissionIds: rolePermIds }),
      }),
    onSuccess: () => {
      notify('success', 'Role permissions updated.');
      queryClient.invalidateQueries({ queryKey: ['roles-matrix'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to update permissions.'),
  });

  const permsByModule = (rolesQuery.data?.permissions || []).reduce<Record<string, PermissionRow[]>>((acc, p) => {
    (acc[p.module] ||= []).push(p);
    return acc;
  }, {});

  const tabOptions: Array<{ id: 'staff' | 'roles'; label: string }> = [
    { id: 'staff', label: 'Staff & User Accounts' },
    ...(can(PERMISSIONS.ROLES_MANAGE) ? [{ id: 'roles' as const, label: 'RBAC Roles & Permissions' }] : []),
  ];

  return (
    <div className="space-y-5">
      <PageToolbar>
        <TabGroup tabs={tabOptions} value={tab} onChange={setTab} />

        {tab === 'staff' && can(PERMISSIONS.STAFF_MANAGE) && (
          <Button
            onClick={() => {
              setRoleId(rolesQuery.data?.roles?.[0]?.id || '');
              setStaffOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Register Staff Member
          </Button>
        )}
      </PageToolbar>

      {tab === 'staff' ? (
        <>
          <SearchBar value={search} onChange={setSearch} placeholder="Search employee ID, name, department..." />
          {staffQuery.isLoading ? (
            <LoadingState message="Loading staff directory..." />
          ) : staffQuery.isError ? (
            <ErrorState message={staffQuery.error.message} />
          ) : (staffQuery.data?.length || 0) === 0 ? (
            <EmptyState title="No staff profiles" description="Register diagnostic center staff members and assign roles." />
          ) : (
            <TableContainer>
              <table className="dcms-table">
                <thead>
                  <tr>
                    <th>Employee ID</th>
                    <th>Staff Member</th>
                    <th>Department / Role</th>
                    <th>Account</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {staffQuery.data!.map((s) => (
                    <tr key={s.id}>
                      <td className="font-mono text-xs font-semibold text-[#123C32] whitespace-nowrap">{s.employee_id}</td>
                      <td>
                        <div className="font-medium text-[#17251F]">{s.full_name}</div>
                        <div className="text-xs text-[#78847D]">{s.email || s.phone || '—'}</div>
                      </td>
                      <td className="text-xs">
                        <div className="font-medium text-[#17251F]">{s.department} · {s.designation}</div>
                        <div className="text-[#78847D]">{s.roles.map((r) => r.name).join(', ') || 'No login role'}</div>
                      </td>
                      <td className="font-mono text-xs text-[#17251F] whitespace-nowrap">{s.username || 'No account'}</td>
                      <td>
                        <StatusBadge status={s.user_id && s.user_is_active === false ? 'inactive' : s.employment_status} />
                      </td>
                      <td className="text-right">
                        <ActionCell>
                          {s.user_id && can(PERMISSIONS.USERS_MANAGE) && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setUserTarget(s);
                                setEditActive(Boolean(s.user_is_active));
                                setEditRoleIds(s.roles.map((r) => r.id));
                                setResetPw('');
                              }}
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              Manage Access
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
        </>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <div className="dcms-card divide-y divide-[#E8EDE9] overflow-hidden h-fit">
            <div className="px-4 py-3 bg-[#F7F9F8] text-xs font-semibold uppercase tracking-wide text-[#78847D]">
              System Roles ({rolesQuery.data?.roles.length || 0})
            </div>
            {(rolesQuery.data?.roles || []).map((role) => (
              <button
                key={role.id}
                type="button"
                onClick={() => {
                  setSelectedRole(role);
                  setRolePermIds(role.permission_ids || []);
                }}
                className={`w-full text-left px-4 py-3 hover:bg-[#F7F9F8] transition-colors cursor-pointer ${
                  selectedRole?.id === role.id ? 'bg-[#EAF4EE] text-[#123C32]' : 'text-[#17251F]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-sm">{role.name}</span>
                  <span className="font-mono text-xs text-[#78847D] shrink-0">{role.permission_ids.length} perms</span>
                </div>
                {role.description && <p className="text-xs text-[#78847D] mt-0.5 leading-snug">{role.description}</p>}
              </button>
            ))}
          </div>

          <div className="lg:col-span-2 dcms-card p-5">
            {!selectedRole ? (
              <div className="py-12 text-center text-sm text-[#78847D]">
                Select a role on the left to inspect or configure its granular permissions.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8EDE9] pb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Shield className="h-4 w-4 text-[#16834B] shrink-0" />
                    <h2 className="text-base font-semibold text-[#17251F] truncate">{selectedRole.name} Permissions</h2>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => saveRolePermsMutation.mutate()}
                    loading={saveRolePermsMutation.isPending}
                  >
                    Save Permissions
                  </Button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[60vh] overflow-y-auto pr-1">
                  {Object.entries(permsByModule).map(([mod, perms]) => (
                    <div key={mod} className="rounded-lg border border-[#E8EDE9] p-3.5 space-y-2.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-[#78847D]">{mod}</h3>
                      {perms.map((p) => (
                        <label key={p.id} className="flex items-start gap-2.5 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            className="h-4 w-4 rounded border-[#D5DFD9] shrink-0 mt-0.5 accent-[#16834B] cursor-pointer"
                            checked={rolePermIds.includes(p.id)}
                            onChange={() =>
                              setRolePermIds(
                                rolePermIds.includes(p.id)
                                  ? rolePermIds.filter((x) => x !== p.id)
                                  : [...rolePermIds, p.id]
                              )
                            }
                          />
                          <span className="min-w-0">
                            <span className="font-mono text-[#17251F] break-all">{p.code}</span>
                            <span className="block text-[#78847D] leading-snug">{p.description}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Register Staff Modal */}
      <Modal open={staffOpen} onClose={() => setStaffOpen(false)} title="Register Staff Member">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createStaffMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Full Name" required>
              <Input required value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </FormField>
            <FormField label="Department" required>
              <Input required value={department} onChange={(e) => setDepartment(e.target.value)} />
            </FormField>
            <FormField label="Designation" required>
              <Input required value={designation} onChange={(e) => setDesignation(e.target.value)} />
            </FormField>
            <FormField label="Phone">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </FormField>
            <FormField label="Email">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </FormField>
          </div>

          <CheckboxField
            checked={createAccount}
            onChange={setCreateAccount}
            label="Create LID Heart Center login account for this staff member"
            className="pt-1 font-medium"
          />

          {createAccount && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border border-[#E8EDE9] bg-[#F7F9F8] p-3">
              <FormField label="Username" required>
                <Input required value={username} onChange={(e) => setUsername(e.target.value)} />
              </FormField>
              <FormField label="Initial Password (min 10)" required>
                <Input type="password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} />
              </FormField>
              <FormField label="Assigned Role" required>
                <Select required value={roleId} onChange={(e) => setRoleId(e.target.value)}>
                  {(rolesQuery.data?.roles || []).map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </Select>
              </FormField>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setStaffOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createStaffMutation.isPending}>Register Staff</Button>
          </div>
        </form>
      </Modal>

      {/* Manage User Access Modal */}
      <Modal
        open={Boolean(userTarget)}
        onClose={() => setUserTarget(null)}
        title={`Manage User Access · ${userTarget?.username || ''}`}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateUserMutation.mutate();
          }}
          className="space-y-4"
        >
          <CheckboxField
            checked={editActive}
            onChange={setEditActive}
            label="Account Active (uncheck to immediately revoke sessions)"
            className="font-medium"
          />

          <div>
            <p className="text-xs font-medium text-[#17251F] mb-2">Assigned Roles</p>
            <div className="max-h-48 overflow-y-auto rounded-lg border border-[#E8EDE9] divide-y divide-[#E8EDE9]">
              {(rolesQuery.data?.roles || []).map((r) => (
                <label key={r.id} className="flex items-center gap-2.5 px-3 py-2 text-xs text-[#17251F] hover:bg-[#EAF4EE]/40 cursor-pointer">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-[#D5DFD9] shrink-0 accent-[#16834B] cursor-pointer"
                    checked={editRoleIds.includes(r.id)}
                    onChange={() =>
                      setEditRoleIds(
                        editRoleIds.includes(r.id) ? editRoleIds.filter((x) => x !== r.id) : [...editRoleIds, r.id]
                      )
                    }
                  />
                  <span>{r.name}</span>
                </label>
              ))}
            </div>
          </div>

          <FormField label="Administrative Password Reset (optional)" hint="Min 10 characters if resetting">
            <Input type="password" minLength={10} value={resetPw} onChange={(e) => setResetPw(e.target.value)} />
          </FormField>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setUserTarget(null)}>Cancel</Button>
            <Button type="submit" loading={updateUserMutation.isPending}>Save Changes</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
