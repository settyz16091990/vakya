import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Bookmark,
  Calendar,
  Columns3,
  LayoutGrid,
  List,
  MessageSquare,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { formatDateIndia } from '../../lib/indiaFormat';
import type {
  AuthClaims,
  CommentRecord,
  CompanyRecord,
  CompanyUserRecord,
  SavedViewRecord,
  TaskRecord,
  VendorRecord,
} from '../../types/vakya';
import { Modal } from '../Modal';

interface TasksCalendarViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  tasks: TaskRecord[];
  comments: CommentRecord[];
  users: CompanyUserRecord[];
  vendors: VendorRecord[];
  savedViews: SavedViewRecord[];
}

const STATUS_COLUMNS: { key: TaskRecord['status']; label: string }[] = [
  { key: 'todo', label: 'To Do' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'review', label: 'Review' },
  { key: 'done', label: 'Done' },
];

export const TasksCalendarView: React.FC<TasksCalendarViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  tasks,
  comments,
  users,
  vendors,
  savedViews,
}) => {
  const companyId = company.companyId;
  const isVendor = claims.role === 'vendor_admin' || claims.role === 'vendor_user';

  const [viewMode, setViewMode] = useState<'table' | 'card' | 'kanban' | 'calendar'>('table');
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskRecord['priority']>('all');
  const [sortBy, setSortBy] = useState<'dueDate' | 'priority' | 'title'>('dueDate');
  const [visibleColumns, setVisibleColumns] = useState<string[]>(['title', 'status', 'priority', 'dueDate']);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [activeTask, setActiveTask] = useState<TaskRecord | null>(null);
  const [commentBody, setCommentBody] = useState('');
  const [savedViewName, setSavedViewName] = useState('');

  // Create form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskRecord['priority']>('medium');
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [assigneeId, setAssigneeId] = useState(currentUser.uid);
  const [sharedVendorId, setSharedVendorId] = useState('');

  const filteredTasks = useMemo(() => {
    const list = tasks.filter((t) => {
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (search.trim()) {
        const s = search.trim().toLowerCase();
        return t.title.toLowerCase().includes(s) || (t.description || '').toLowerCase().includes(s);
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      if (sortBy === 'priority') return a.priority.localeCompare(b.priority);
      return (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
    });
  }, [tasks, search, priorityFilter, sortBy]);

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || readOnly || isVendor) return;
    const path = `companies/${companyId}/tasks`;
    try {
      await addDoc(collection(db, path), {
        companyId,
        title: title.trim(),
        description: description.trim(),
        status: 'todo',
        priority,
        dueDate,
        ownerId: currentUser.uid,
        assigneeId: assigneeId || currentUser.uid,
        teamId: claims.teamId || '',
        departmentId: claims.departmentId || '',
        sharedWithVendorId: sharedVendorId || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setTitle('');
      setDescription('');
      setShowCreateModal(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleStatusChange = async (task: TaskRecord, status: TaskRecord['status']) => {
    if (readOnly || isVendor) return;
    const path = `companies/${companyId}/tasks/${task.id}`;
    try {
      await updateDoc(doc(db, path), { status, updatedAt: serverTimestamp() });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleBulkDone = async () => {
    if (readOnly || isVendor || selectedIds.length === 0) return;
    for (const id of selectedIds) {
      const path = `companies/${companyId}/tasks/${id}`;
      try {
        await updateDoc(doc(db, path), { status: 'done', updatedAt: serverTimestamp() });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
    setSelectedIds([]);
  };

  const handleDeleteTask = async (taskId: string) => {
    if (readOnly || isVendor) return;
    const path = `companies/${companyId}/tasks/${taskId}`;
    try {
      await deleteDoc(doc(db, path));
      if (activeTask?.id === taskId) setActiveTask(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTask || !commentBody.trim() || readOnly || isVendor) return;
    const mentions = Array.from(commentBody.matchAll(/@([a-zA-Z0-9._-]+)/g)).map((m) => m[1]);
    const path = `companies/${companyId}/comments`;
    try {
      await addDoc(collection(db, path), {
        companyId,
        recordType: 'task',
        recordId: activeTask.id,
        authorUid: currentUser.uid,
        authorName: currentUser.name,
        body: commentBody.trim(),
        mentions,
        createdAt: serverTimestamp(),
      });
      setCommentBody('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleSaveView = async () => {
    if (!savedViewName.trim() || readOnly) return;
    const path = `companies/${companyId}/savedViews`;
    try {
      await addDoc(collection(db, path), {
        companyId,
        ownerId: currentUser.uid,
        moduleKey: 'tasks',
        name: savedViewName.trim(),
        filters: { priority: priorityFilter },
        columns: visibleColumns,
        sortBy,
        viewMode: viewMode === 'calendar' ? 'table' : viewMode,
        createdAt: serverTimestamp(),
      });
      setSavedViewName('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const taskComments = activeTask
    ? comments.filter((c) => c.recordType === 'task' && c.recordId === activeTask.id)
    : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold">Tasks, Reminders &amp; Calendar</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Reusable list views with saved views, bulk actions, @mentions, and scope-enforced visibility.
          </p>
        </div>
        {!isVendor && (
          <button
            type="button"
            disabled={readOnly}
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173B6B] disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            New Task
          </button>
        )}
      </div>

      {/* Toolbar: Search, Filter, Sort, Saved Views, View Mode Switcher */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks..."
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs"
            />
          </div>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as typeof priorityFilter)}
            aria-label="Filter by priority"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          >
            <option value="all">All priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort tasks"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          >
            <option value="dueDate">Sort: Due date</option>
            <option value="priority">Sort: Priority</option>
            <option value="title">Sort: Title</option>
          </select>
          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => void handleBulkDone()}
              className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white"
            >
              Mark {selectedIds.length} Done
            </button>
          )}
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          {[
            { id: 'table' as const, label: 'Table', icon: List },
            { id: 'card' as const, label: 'Cards', icon: LayoutGrid },
            { id: 'kanban' as const, label: 'Kanban', icon: Columns3 },
            { id: 'calendar' as const, label: 'Calendar', icon: Calendar },
          ].map((m) => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewMode(m.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium ${
                  viewMode === m.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Saved Views + Column Chooser Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-medium">
            <Bookmark className="h-3.5 w-3.5" /> Saved views:
          </span>
          {savedViews.map((sv) => (
            <button
              key={sv.id}
              type="button"
              onClick={() => {
                setPriorityFilter((sv.filters?.priority as typeof priorityFilter) || 'all');
                setViewMode(sv.viewMode || 'table');
                setVisibleColumns(sv.columns || ['title', 'status', 'priority', 'dueDate']);
              }}
              className="underline hover:text-slate-900 dark:hover:text-slate-100"
            >
              {sv.name}
            </button>
          ))}
          <input
            type="text"
            value={savedViewName}
            onChange={(e) => setSavedViewName(e.target.value)}
            placeholder="Save current view..."
            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs w-36"
          />
          <button
            type="button"
            disabled={!savedViewName.trim() || readOnly}
            onClick={() => void handleSaveView()}
            className="font-medium text-[#1D4ED8] dark:text-sky-400 disabled:opacity-40"
          >
            Save
          </button>
        </div>

        <div className="flex items-center gap-3">
          <span>Columns:</span>
          {['status', 'priority', 'dueDate'].map((col) => (
            <label key={col} className="inline-flex items-center gap-1 cursor-pointer capitalize">
              <input
                type="checkbox"
                checked={visibleColumns.includes(col)}
                onChange={() =>
                  setVisibleColumns((prev) =>
                    prev.includes(col) ? prev.filter((c) => c !== col) : [...prev, col]
                  )
                }
              />
              {col}
            </label>
          ))}
        </div>
      </div>

      {/* Empty State */}
      {filteredTasks.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">No tasks found</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Create your first task or reminder to track assignments, due dates, and comments.
          </p>
        </div>
      ) : viewMode === 'table' ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="px-4 py-3 w-8" />
                <th className="px-4 py-3 font-medium">Task</th>
                {visibleColumns.includes('status') && <th className="px-4 py-3 font-medium">Status</th>}
                {visibleColumns.includes('priority') && <th className="px-4 py-3 font-medium">Priority</th>}
                {visibleColumns.includes('dueDate') && <th className="px-4 py-3 font-medium">Due Date</th>}
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredTasks.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(t.id)}
                      onChange={() =>
                        setSelectedIds((prev) =>
                          prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                        )
                      }
                      aria-label={`Select ${t.title}`}
                    />
                  </td>
                  <td className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => setActiveTask(t)} className="hover:underline text-left">
                      {t.title}
                    </button>
                  </td>
                  {visibleColumns.includes('status') && (
                    <td className="px-4 py-3">
                      <select
                        value={t.status}
                        disabled={readOnly || isVendor}
                        onChange={(e) => void handleStatusChange(t, e.target.value as TaskRecord['status'])}
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                      >
                        {STATUS_COLUMNS.map((s) => (
                          <option key={s.key} value={s.key}>{s.label}</option>
                        ))}
                      </select>
                    </td>
                  )}
                  {visibleColumns.includes('priority') && (
                    <td className="px-4 py-3 capitalize font-medium">{t.priority}</td>
                  )}
                  {visibleColumns.includes('dueDate') && (
                    <td className="px-4 py-3 tabular-nums text-slate-500">{formatDateIndia(t.dueDate)}</td>
                  )}
                  <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                    <button type="button" onClick={() => setActiveTask(t)} className="text-[#1D4ED8] dark:text-sky-400 hover:underline">
                      Comments
                    </button>
                    {!isVendor && (
                      <button type="button" onClick={() => void handleDeleteTask(t.id)} aria-label={`Delete ${t.title}`} className="text-red-600 hover:text-red-800">
                        <Trash2 className="h-3.5 w-3.5 inline" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : viewMode === 'card' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredTasks.map((t) => (
            <div key={t.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
              <button type="button" onClick={() => setActiveTask(t)} className="text-sm font-display font-semibold text-left hover:underline">
                {t.title}
              </button>
              <p className="text-xs text-slate-500">
                {t.status.replace('_', ' ')} · {t.priority} · Due {formatDateIndia(t.dueDate)}
              </p>
              {t.description && <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{t.description}</p>}
            </div>
          ))}
        </div>
      ) : viewMode === 'kanban' ? (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {STATUS_COLUMNS.map((col) => {
            const colTasks = filteredTasks.filter((t) => t.status === col.key);
            return (
              <div key={col.key} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-900/50 p-3 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold px-1">
                  <span>{col.label}</span>
                  <span className="tabular-nums text-slate-500">{colTasks.length}</span>
                </div>
                {colTasks.map((t) => (
                  <div key={t.id} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5">
                    <button type="button" onClick={() => setActiveTask(t)} className="text-xs font-semibold text-left hover:underline">
                      {t.title}
                    </button>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {t.priority} · {formatDateIndia(t.dueDate)}
                    </p>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="text-sm font-display font-semibold">Upcoming Schedule (DD-MMM-YYYY · IST)</h2>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {filteredTasks.map((t) => (
              <div key={t.id} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium">{t.title}</p>
                  <p className="text-slate-500 capitalize">{t.status.replace('_', ' ')} · {t.priority}</p>
                </div>
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {formatDateIndia(t.dueDate)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create Task Modal */}
      <Modal open={showCreateModal} onClose={() => setShowCreateModal(false)} title="Create Task or Reminder">
        <form onSubmit={handleCreateTask} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Title</label>
            <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Description</label>
            <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Priority</label>
              <select value={priority} onChange={(e) => setPriority(e.target.value as TaskRecord['priority'])} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Due Date</label>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Assign To</label>
              <select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                {users.map((u) => <option key={u.uid} value={u.uid}>{u.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Share with Vendor (Optional)</label>
              <select value={sharedVendorId} onChange={(e) => setSharedVendorId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="">Internal only</option>
                {vendors.filter((v) => v.status === 'active').map((v) => (
                  <option key={v.id} value={v.id}>{v.vendorName}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreateModal(false)} className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium">
              Cancel
            </button>
            <button type="submit" className="rounded-lg bg-[#0F294A] px-5 py-2 text-xs font-semibold text-white">
              Create Task
            </button>
          </div>
        </form>
      </Modal>

      {/* Task Comments (@mentions) & Activity Modal */}
      <Modal
        open={Boolean(activeTask)}
        onClose={() => setActiveTask(null)}
        title={activeTask?.title || ''}
        subtitle={activeTask ? `Due ${formatDateIndia(activeTask.dueDate)} · Priority: ${activeTask.priority}` : ''}
      >
        {activeTask && (
          <div className="space-y-5 text-sm">
            {activeTask.description && (
              <p className="text-slate-600 dark:text-slate-300">{activeTask.description}</p>
            )}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                <MessageSquare className="h-3.5 w-3.5" /> Comments &amp; Activity ({taskComments.length})
              </h3>
              {taskComments.length === 0 ? (
                <p className="text-xs text-slate-500">No comments yet. Use @name to mention a teammate.</p>
              ) : (
                <div className="space-y-2.5 max-h-56 overflow-y-auto">
                  {taskComments.map((c) => (
                    <div key={c.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs">
                      <div className="flex items-center justify-between text-slate-500 mb-1">
                        <strong className="text-slate-800 dark:text-slate-200">{c.authorName || 'Member'}</strong>
                        <span className="tabular-nums">{formatDateIndia(c.createdAt)}</span>
                      </div>
                      <p className="text-slate-700 dark:text-slate-300">{c.body}</p>
                    </div>
                  ))}
                </div>
              )}
              {!isVendor && !readOnly && (
                <form onSubmit={handleAddComment} className="flex gap-2">
                  <input
                    type="text"
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder="Write a comment... type @teammate to mention"
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                  <button type="submit" className="rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-medium text-white">
                    Post
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
