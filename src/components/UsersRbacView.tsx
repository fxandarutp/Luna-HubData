import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Shield, Users as UsersIcon, History, X, Pencil } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  MODULE_LABELS,
  type AuditLogEntry,
  type AuthUser,
  type ModuleKey,
  type PermissionEntry,
  type UserRole,
} from '../shared/types';

import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import type { AppRoute } from './AppShell';

interface UsersRbacViewProps {
  currentUser: AuthUser;
  onUserProfileChanged: () => void;
  onNavigate?: (path: AppRoute) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const ROLES: UserRole[] = ['ADMIN', 'MANAGER', 'SALES', 'SUPPORT_DGP', 'FINANCE'];
const MODULES: ModuleKey[] = [
  'dashboard',
  'deep_analytics',
  'merchants',
  'billing',
  'qris_mid',
  'backup',
  'references',
  'users',
  'audit_logs',
];

interface UserListItem {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  division: string;
  area: string;
  isActive: boolean;
  createdAt: string;
}

export const UsersRbacView: React.FC<UsersRbacViewProps> = ({
  currentUser,
  onUserProfileChanged,
  onNavigate,
  onNotify,
}) => {
  const [tab, setTab] = useState<'users' | 'matrix' | 'audit'>('users');
  const [users, setUsers] = useState<UserListItem[]>([]);
  const [permissions, setPermissions] = useState<PermissionEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [selectedRole, setSelectedRole] = useState<UserRole>('SALES');
  const [loading, setLoading] = useState(true);

  // User modal
  const [modalOpen, setModalOpen] = useState(false);
  const modalPresence = useAnimatedPresence(modalOpen, 200);
  const [editingUser, setEditingUser] = useState<UserListItem | null>(null);
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'SALES' as UserRole,
    division: 'Commercial',
    area: 'Jakarta Selatan',
    isActive: true,
  });
  const [saving, setSaving] = useState(false);

  const canCreate = currentUser.permissions.users.canCreate;
  const canEdit = currentUser.permissions.users.canEdit;
  const canViewAuditLogs = Boolean(currentUser.permissions.audit_logs?.canView);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, pRes, aRes] = await Promise.all([
        apiRequest<{ users: UserListItem[] }>('/api/users'),
        apiRequest<{ permissions: PermissionEntry[] }>('/api/permissions'),
        canViewAuditLogs
          ? apiRequest<{ logs: AuditLogEntry[] }>('/api/audit-logs?page=1&pageSize=25')
          : Promise.resolve({ logs: [] as AuditLogEntry[] }),
      ]);
      setUsers(uRes.users);
      setPermissions(pRes.permissions);
      setAuditLogs(aRes.logs);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load user settings.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify, canViewAuditLogs]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openCreateModal = () => {
    setEditingUser(null);
    setForm({
      name: '',
      email: '',
      password: '',
      role: 'SALES',
      division: 'Commercial',
      area: 'Jakarta Selatan',
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEditModal = (u: UserListItem) => {
    setEditingUser(u);
    setForm({
      name: u.name,
      email: u.email,
      password: '',
      role: u.role,
      division: u.division,
      area: u.area,
      isActive: u.isActive,
    });
    setModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingUser) {
        await apiRequest(`/api/users/${editingUser.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        onNotify(`Updated user ${form.name}.`);
      } else {
        await apiRequest('/api/users', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        onNotify(`Created user ${form.name}.`);
      }
      setModalOpen(false);
      await loadAll();
      if (editingUser?.id === currentUser.id) onUserProfileChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save user.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const togglePermissionCell = async (
    role: UserRole,
    moduleKey: ModuleKey,
    field: 'canView' | 'canCreate' | 'canEdit' | 'canDelete' | 'canExport',
  ) => {
    if (!canEdit) return;
    const current = permissions.find((p) => p.role === role && p.moduleKey === moduleKey) ?? {
      role,
      moduleKey,
      canView: false,
      canCreate: false,
      canEdit: false,
      canDelete: false,
      canExport: false,
    };
    const next = { ...current, [field]: !current[field] };
    try {
      await apiRequest('/api/permissions', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      setPermissions((prev) => {
        const exists = prev.some((p) => p.role === role && p.moduleKey === moduleKey);
        if (!exists) return [...prev, next];
        return prev.map((p) => (p.role === role && p.moduleKey === moduleKey ? next : p));
      });
      onNotify(`Updated ${role} access for ${MODULE_LABELS[moduleKey]}.`);
      if (role === currentUser.role) onUserProfileChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update permission.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation bar */}
      <div className="glass-panel rounded-[24px] p-2 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'users'}
            onClick={() => setTab('users')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              tab === 'users' ? 'bg-[#6D28D9] text-white' : 'text-[#4C476B] hover:bg-[#EDE9FE]/70'
            }`}
          >
            <UsersIcon className="w-3.5 h-3.5" />
            <span>Team Directory</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'matrix'}
            onClick={() => setTab('matrix')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              tab === 'matrix' ? 'bg-[#6D28D9] text-white' : 'text-[#4C476B] hover:bg-[#EDE9FE]/70'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Permission Matrix</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'audit'}
            onClick={() => setTab('audit')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              tab === 'audit' ? 'bg-[#6D28D9] text-white' : 'text-[#4C476B] hover:bg-[#EDE9FE]/70'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Audit Log</span>
          </button>
        </div>

        {tab === 'users' && canCreate && (
          <button
            type="button"
            onClick={openCreateModal}
            className="flex items-center gap-1.5 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold px-4 py-2 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add User</span>
          </button>
        )}
        {tab === 'audit' && canViewAuditLogs && onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('/settings/audit-logs')}
            className="flex items-center gap-1.5 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold px-4 py-2 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            <span>Open Full Audit Explorer</span>
          </button>
        )}
      </div>

      {/* Team Directory */}
      {tab === 'users' && (
        <section className="glass-panel rounded-[24px] overflow-hidden anim-panel-enter">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-purple-900/10 text-[11px] font-semibold text-[#4C476B]">
                  <th className="px-5 py-3.5 whitespace-nowrap">Sales Name / Display Name</th>
                  <th className="px-5 py-3.5 whitespace-nowrap">Email</th>
                  <th className="px-5 py-3.5 whitespace-nowrap">Role</th>
                  <th className="px-5 py-3.5 whitespace-nowrap">Division & Area</th>
                  <th className="px-5 py-3.5 whitespace-nowrap">Status</th>
                  <th className="px-5 py-3.5 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-purple-950/[0.08] text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-[#4C476B]">
                      Loading team members...
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="hover:bg-purple-500/[0.06]">
                      <td className="px-5 py-3 font-semibold text-[#1E1B4B] whitespace-nowrap">
                        {u.name}
                      </td>
                      <td className="px-5 py-3 text-[#4C476B] whitespace-nowrap">{u.email}</td>
                      <td className="px-5 py-3 whitespace-nowrap">
                        <span className="font-mono text-[11px] font-semibold text-[#4C1D95] bg-[#EDE9FE] px-2 py-0.5 rounded">
                          {u.role}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-[#4C476B] whitespace-nowrap">
                        {u.division} · {u.area}
                      </td>
                      <td className="px-5 py-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                            u.isActive
                              ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                              : 'text-rose-700 bg-rose-50 border-rose-200'
                          }`}
                        >
                          {u.isActive ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="inline-flex items-center gap-1 text-[#6D28D9] hover:text-[#4C1D95] font-semibold cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Interactive RBAC Matrix */}
      {tab === 'matrix' && (
        <section className="glass-panel rounded-[24px] overflow-hidden anim-panel-enter">
          <div className="px-5 py-4 border-b border-purple-900/10 flex items-center justify-between flex-wrap gap-3">
            <div>
              <h2 className="text-base font-bold text-[#1E1B4B]">Module-Based RBAC Matrix</h2>
              <p className="text-xs text-[#4C476B] mt-0.5">
                Changes enforce immediately across backend APIs and frontend navigation
              </p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {ROLES.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setSelectedRole(r)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold cursor-pointer ${
                    selectedRole === r
                      ? 'bg-[#6D28D9] text-white'
                      : 'bg-[#EDE9FE]/70 text-[#4C1D95] hover:bg-[#DDD6FE]'
                  }`}
                >
                  {r.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-purple-900/10 text-[11px] font-semibold text-[#4C476B]">
                  <th className="px-5 py-3.5">Module</th>
                  <th className="px-4 py-3.5 text-center">View</th>
                  <th className="px-4 py-3.5 text-center">Create</th>
                  <th className="px-4 py-3.5 text-center">Edit</th>
                  <th className="px-4 py-3.5 text-center">Delete</th>
                  <th className="px-4 py-3.5 text-center">Export</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-purple-950/[0.08] text-sm">
                {MODULES.map((mod) => {
                  const row = permissions.find(
                    (p) => p.role === selectedRole && p.moduleKey === mod,
                  );
                  const fields: Array<
                    'canView' | 'canCreate' | 'canEdit' | 'canDelete' | 'canExport'
                  > = ['canView', 'canCreate', 'canEdit', 'canDelete', 'canExport'];
                  return (
                    <tr key={mod} className="hover:bg-purple-500/[0.06]">
                      <td className="px-5 py-3 font-semibold text-[#1E1B4B]">
                        {MODULE_LABELS[mod]}
                      </td>
                      {fields.map((field) => {
                        const checked = Boolean(row?.[field]);
                        const lockedAdmin =
                          selectedRole === 'ADMIN' &&
                          mod === 'users' &&
                          (field === 'canView' || field === 'canEdit');
                        const lockedImmutable =
                          mod === 'audit_logs' &&
                          (field === 'canCreate' || field === 'canEdit' || field === 'canDelete');
                        return (
                          <td key={field} className="px-4 py-3 text-center">
                            <input
                              type="checkbox"
                              aria-label={`${selectedRole} ${MODULE_LABELS[mod]} ${field.replace('can', '')}`}
                              checked={checked}
                              disabled={!canEdit || lockedAdmin || lockedImmutable}
                              title={lockedImmutable ? 'Audit Logs are strictly append-only' : undefined}
                              onChange={() => void togglePermissionCell(selectedRole, mod, field)}
                              className="w-4 h-4 accent-[#6D28D9] cursor-pointer disabled:opacity-40"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Audit Log */}
      {tab === 'audit' && (
        <section className="glass-panel rounded-[24px] overflow-hidden anim-panel-enter">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-purple-900/10 text-[11px] font-semibold text-[#4C476B]">
                  <th className="px-5 py-3.5 whitespace-nowrap">Timestamp</th>
                  <th className="px-5 py-3.5 whitespace-nowrap">User</th>
                  <th className="px-5 py-3.5 whitespace-nowrap">Module</th>
                  <th className="px-5 py-3.5 whitespace-nowrap">Action</th>
                  <th className="px-5 py-3.5">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-purple-950/[0.08] text-xs">
                {!canViewAuditLogs ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-[#4C476B]">
                      Your role does not have permission to view Audit Logs.
                    </td>
                  </tr>
                ) : auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-[#4C476B]">
                      No audit events recorded yet.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-purple-500/[0.06]">
                      <td className="px-5 py-3 font-mono text-[#4C476B] whitespace-nowrap tabular-nums">
                        {new Date(log.createdAt).toLocaleString('en-GB', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </td>
                      <td className="px-5 py-3 font-semibold text-[#1E1B4B] whitespace-nowrap">
                        {log.userName}
                      </td>
                      <td className="px-5 py-3 whitespace-nowrap text-[#4C1D95]">{log.moduleKey}</td>
                      <td className="px-5 py-3 whitespace-nowrap">
                        <span className="font-mono text-[10px] font-semibold bg-[#EDE9FE] text-[#4C1D95] px-2 py-0.5 rounded">
                          {log.action}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-[#4C476B]">{log.details || log.recordId || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Create / Edit User Modal */}
      {modalPresence.mounted && createPortal(
        <div className="fixed inset-0 z-[10010] flex items-center justify-center p-4">
          <div
            className={`fixed inset-0 glass-drawer-backdrop ${
              modalPresence.closing ? 'anim-backdrop-out' : 'anim-backdrop-in'
            }`}
            onClick={() => setModalOpen(false)}
          />
          <form
            onSubmit={handleSaveUser}
            role="dialog"
            aria-modal="true"
            aria-label={editingUser ? 'Edit User' : 'Add User'}
            className={`relative z-10 w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain glass-modal-surface rounded-3xl p-6 space-y-4 ${
              modalPresence.closing ? 'anim-modal-out' : 'anim-modal-in'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1E1B4B]">
                {editingUser ? 'Edit Team Member' : 'Add Team Member'}
              </h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-[#4C476B] hover:bg-[#EDE9FE]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor="u-name" className="block text-xs font-semibold text-[#1E1B4B] mb-1">
                  Display Name (Sales Name) *
                </label>
                <input
                  id="u-name"
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="u-email" className="block text-xs font-semibold text-[#1E1B4B] mb-1">
                  Email *
                </label>
                <input
                  id="u-email"
                  type="email"
                  required
                  disabled={Boolean(editingUser)}
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm disabled:opacity-60"
                />
              </div>
              <div>
                <label htmlFor="u-pass" className="block text-xs font-semibold text-[#1E1B4B] mb-1">
                  {editingUser ? 'Reset Password (optional, min 8)' : 'Password (optional, min 8)'}
                </label>
                <input
                  id="u-pass"
                  type="password"
                  minLength={form.password ? 8 : undefined}
                  value={form.password}
                  onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                  className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm"
                  placeholder="Leave blank for Google sign-in only"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="u-role" className="block text-xs font-semibold text-[#1E1B4B] mb-1">
                    Role
                  </label>
                  <select
                    id="u-role"
                    value={form.role}
                    onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as UserRole }))}
                    className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="u-div" className="block text-xs font-semibold text-[#1E1B4B] mb-1">
                    Division
                  </label>
                  <input
                    id="u-div"
                    type="text"
                    value={form.division}
                    onChange={(e) => setForm((f) => ({ ...f, division: e.target.value }))}
                    className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="u-area" className="block text-xs font-semibold text-[#1E1B4B] mb-1">
                  Sales Area
                </label>
                <input
                  id="u-area"
                  type="text"
                  value={form.area}
                  onChange={(e) => setForm((f) => ({ ...f, area: e.target.value }))}
                  className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-[#1E1B4B] pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                  className="w-4 h-4 accent-[#6D28D9]"
                />
                <span>Account is active</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#4C476B] hover:bg-[#EDE9FE]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving...' : editingUser ? 'Save User' : 'Create User'}
              </button>
            </div>
          </form>
        </div>,
        document.body,
      )}
    </div>
  );
};
