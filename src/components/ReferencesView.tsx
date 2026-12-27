import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, Check, X, Pencil } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  REFERENCE_CATEGORY_LABELS,
  type AuthUser,
  type MasterReference,
  type ReferenceCategory,
} from '../shared/types';

interface ReferencesViewProps {
  user: AuthUser;
  onReferencesChanged: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const CATEGORIES = Object.keys(REFERENCE_CATEGORY_LABELS) as ReferenceCategory[];

export const ReferencesView: React.FC<ReferencesViewProps> = ({
  user,
  onReferencesChanged,
  onNotify,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<ReferenceCategory>('TYPE_OF_BUSINESS');
  const [refs, setRefs] = useState<MasterReference[]>([]);
  const [loading, setLoading] = useState(true);
  const [newValue, setNewValue] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [busy, setBusy] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editDesc, setEditDesc] = useState('');

  const canCreate = user.permissions.references.canCreate;
  const canEdit = user.permissions.references.canEdit;
  const canDelete = user.permissions.references.canDelete;

  const loadRefs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ references: MasterReference[] }>(
        '/api/references?includeInactive=true',
      );
      setRefs(res.references);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load references.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  const activeList = refs.filter((r) => r.category === selectedCategory);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newValue.trim()) return;
    setBusy(true);
    try {
      await apiRequest('/api/references', {
        method: 'POST',
        body: JSON.stringify({
          category: selectedCategory,
          value: newValue.trim(),
          description: newDesc.trim(),
          isActive: true,
        }),
      });
      setNewValue('');
      setNewDesc('');
      onNotify('Reference option added.');
      await loadRefs();
      onReferencesChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add option.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (item: MasterReference) => {
    if (!editValue.trim()) return;
    setBusy(true);
    try {
      await apiRequest(`/api/references/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          value: editValue.trim(),
          description: editDesc.trim(),
          isActive: item.isActive,
        }),
      });
      setEditingId(null);
      onNotify('Reference updated.');
      await loadRefs();
      onReferencesChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update option.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (item: MasterReference) => {
    setBusy(true);
    try {
      await apiRequest(`/api/references/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      onNotify(item.isActive ? 'Option deactivated.' : 'Option activated.');
      await loadRefs();
      onReferencesChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update status.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (item: MasterReference) => {
    setBusy(true);
    try {
      await apiRequest(`/api/references/${item.id}`, { method: 'DELETE' });
      onNotify('Reference deleted.');
      await loadRefs();
      onReferencesChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete option.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* Category list */}
      <aside className="lg:col-span-4 xl:col-span-3 glass-panel rounded-[24px] p-3 space-y-1">
        <div className="px-3 py-1.5 text-[11px] font-semibold text-[#4C476B]">
          Reference Categories
        </div>
        {CATEGORIES.map((cat) => {
          const count = refs.filter((r) => r.category === cat).length;
          const active = selectedCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setSelectedCategory(cat);
                setEditingId(null);
              }}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium cursor-pointer ${
                active
                  ? 'glass-nav-active font-semibold'
                  : 'text-[#4C476B] hover:bg-[#FAF8FF]/75 hover:text-[#1E1B4B]'
              }`}
            >
              <span className="truncate">{REFERENCE_CATEGORY_LABELS[cat]}</span>
              <span className="font-mono text-[11px] tabular-nums opacity-75">{count}</span>
            </button>
          );
        })}
      </aside>

      {/* Values panel */}
      <section className="lg:col-span-8 xl:col-span-9 glass-panel rounded-[24px] overflow-hidden">
        <div className="px-5 py-4 border-b border-purple-900/10">
          <h2 className="text-base font-bold text-[#1E1B4B]">
            {REFERENCE_CATEGORY_LABELS[selectedCategory]}
          </h2>
          <p className="text-xs text-[#4C476B] mt-0.5">
            Dynamic dropdown options replacing the legacy <span className="font-semibold">Dropdown List</span> sheet
          </p>
        </div>

        {canCreate && (
          <form
            onSubmit={handleAdd}
            className="px-5 py-4 border-b border-purple-900/10 bg-[#FAF8FF]/35 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
          >
            <div className="sm:col-span-5">
              <label htmlFor="ref-val" className="block text-[11px] font-semibold text-[#1E1B4B] mb-1">
                New Option Value
              </label>
              <input
                id="ref-val"
                type="text"
                required
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder={`Add ${REFERENCE_CATEGORY_LABELS[selectedCategory]}...`}
                className="glass-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-5">
              <label htmlFor="ref-desc" className="block text-[11px] font-semibold text-[#1E1B4B] mb-1">
                Description (Optional)
              </label>
              <input
                id="ref-desc"
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Context or notes"
                className="glass-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold py-2 px-3 cursor-pointer disabled:opacity-60"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-purple-950/[0.08]">
          {loading ? (
            <div className="px-5 py-8 text-center text-xs text-[#4C476B]">Loading options...</div>
          ) : activeList.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-[#4C476B]">
              No options configured in this category yet.
            </div>
          ) : (
            activeList.map((item) => {
              const isEditing = editingId === item.id;
              return (
                <div
                  key={item.id}
                  className="px-5 py-3 flex items-center justify-between gap-4 hover:bg-purple-500/[0.06]"
                >
                  {isEditing ? (
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        className="glass-input rounded-lg px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        placeholder="Description"
                        className="glass-input rounded-lg px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  ) : (
                    <div className="min-w-0">
                      <div
                        className={`text-sm font-semibold ${
                          item.isActive ? 'text-[#1E1B4B]' : 'text-[#4C476B] line-through'
                        }`}
                      >
                        {item.value}
                      </div>
                      {item.description && (
                        <div className="text-xs text-[#4C476B] truncate">{item.description}</div>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-2 shrink-0">
                    {isEditing ? (
                      <>
                        <button
                          type="button"
                          aria-label="Save option"
                          disabled={busy}
                          onClick={() => handleSaveEdit(item)}
                          className="p-1.5 rounded-lg bg-[#6D28D9] text-white cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Cancel edit"
                          onClick={() => setEditingId(null)}
                          className="p-1.5 rounded-lg text-[#4C476B] hover:bg-[#EDE9FE] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        {canEdit && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleActive(item)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                              item.isActive
                                ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                                : 'text-[#4C476B] bg-slate-100 hover:bg-slate-200'
                            }`}
                          >
                            {item.isActive ? 'Active' : 'Inactive'}
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            aria-label={`Edit ${item.value}`}
                            onClick={() => {
                              setEditingId(item.id);
                              setEditValue(item.value);
                              setEditDesc(item.description || '');
                            }}
                            className="p-1.5 rounded-lg text-[#4C476B] hover:bg-[#EDE9FE] hover:text-[#4C1D95] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            aria-label={`Delete ${item.value}`}
                            disabled={busy}
                            onClick={() => handleDelete(item)}
                            className="p-1.5 rounded-lg text-[#4C476B] hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
};
