import React, { useMemo, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import {
  CheckCircle2,
  Copy,
  Link2,
  Plus,
  RefreshCw,
  ShieldOff,
  Trash2,
  XCircle,
} from 'lucide-react';
import { functions } from '../../lib/firebase';
import { formatDateIndia, isValidEmail, normalizeEmail } from '../../lib/indiaFormat';
import type {
  AuthClaims,
  CompanyRecord,
  VendorInviteRecord,
  VendorRecord,
} from '../../types/vakya';

interface VendorsViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  readOnly: boolean;
  vendors: VendorRecord[];
  vendorInvites: VendorInviteRecord[];
}

const STATUS_FILTERS = [
  'all',
  'invited',
  'pending_approval',
  'active',
  'rejected',
  'suspended',
  'removed',
] as const;

export const VendorsView: React.FC<VendorsViewProps> = ({
  company,
  claims,
  readOnly,
  vendors,
  vendorInvites,
}) => {
  const isAdmin = claims.role === 'company_admin';
  const isVendor = claims.role === 'vendor_admin' || claims.role === 'vendor_user';

  const [mode, setMode] = useState<'invite' | 'direct'>('invite');
  const [vendorName, setVendorName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [userLimit, setUserLimit] = useState(5);

  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_FILTERS)[number]>('all');
  const [rejectingVendorId, setRejectingVendorId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [suspendingVendorId, setSuspendingVendorId] = useState<string | null>(null);
  const [suspendReason, setSuspendReason] = useState('');

  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pendingCount = useMemo(
    () => vendors.filter((v) => v.status === 'pending_approval').length,
    [vendors]
  );

  const filteredVendors = useMemo(() => {
    if (statusFilter === 'all') return vendors;
    if (statusFilter === 'active') {
      return vendors.filter((v) => v.status === 'active' || v.status === 'approved');
    }
    return vendors.filter((v) => v.status === statusFilter);
  }, [vendors, statusFilter]);

  const handleCreateVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const norm = normalizeEmail(contactEmail);
    if (!vendorName.trim() || !isValidEmail(norm)) {
      setNotice('Enter a valid vendor company name and contact email address.');
      return;
    }
    if (mode === 'direct' && !contactName.trim()) {
      setNotice('Enter the primary contact person name when adding a vendor directly.');
      return;
    }
    setBusy(true);
    try {
      const fn = httpsCallable(functions, 'manageVendor');
      if (mode === 'invite') {
        await fn({
          action: 'invite_vms',
          vendorName: vendorName.trim(),
          contactName: contactName.trim(),
          contactEmail: norm,
          userLimit,
        });
        setNotice(`Single-use VMS link created for ${norm} (valid 7 days).`);
      } else {
        await fn({
          action: 'add_direct',
          vendorName: vendorName.trim(),
          contactName: contactName.trim(),
          contactEmail: norm,
          phone: phone.trim(),
          gstNumber: gstNumber.trim().toUpperCase(),
          userLimit,
        });
        setNotice(`Vendor "${vendorName.trim()}" added directly and activated.`);
      }
      setVendorName('');
      setContactName('');
      setContactEmail('');
      setPhone('');
      setGstNumber('');
    } catch {
      setNotice('Vendor onboarding links execute through Vakya backend services once deployed.');
    } finally {
      setBusy(false);
    }
  };

  const handleInviteAction = async (inviteId: string, action: 'resend_invite' | 'cancel_invite') => {
    setBusy(true);
    setNotice(null);
    try {
      const fn = httpsCallable(functions, 'manageVendor');
      await fn({ action, inviteId });
      setNotice(action === 'resend_invite' ? 'VMS invitation link renewed for 7 days.' : 'VMS invitation cancelled.');
    } catch {
      setNotice('Could not update invitation right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleVendorAction = async (
    vendorId: string,
    action: 'approve' | 'reject' | 'suspend' | 'reactivate' | 'remove',
    reason?: string
  ) => {
    if (action === 'reject' && !reason?.trim()) {
      setNotice('A rejection reason is required before rejecting a vendor.');
      return;
    }
    setNotice(null);
    setBusy(true);
    try {
      const fn = httpsCallable(functions, 'manageVendor');
      await fn({ action, vendorId, reason: reason?.trim() || undefined });
      setNotice(`Vendor updated (${action}).`);
      setRejectingVendorId(null);
      setRejectReason('');
      setSuspendingVendorId(null);
      setSuspendReason('');
    } catch {
      setNotice('Vendor lifecycle changes execute securely via Vakya backend services.');
    } finally {
      setBusy(false);
    }
  };

  if (isVendor) {
    const myVendor = vendors.find((v) => v.id === claims.vendorId);
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2">
          <h1 className="text-xl font-display font-bold">
            Vendor Partner — {myVendor?.vendorName || 'Partner Account'}
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Scoped strictly to {company.name}. Open the ATS Vendor Portal to view shared job requirements and track your submissions.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold flex items-center gap-2.5">
            <span>Vendors (VMS)</span>
            {pendingCount > 0 && (
              <span className="rounded-full bg-amber-100 dark:bg-amber-950 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
                {pendingCount} Pending Approval
              </span>
            )}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {vendors.filter((v) => v.status !== 'removed').length} of {company.limits?.vendors || 0} vendor slots used · Vendors belong strictly to {company.name}
          </p>
        </div>
      </div>

      {notice && (
        <div role="status" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-xs">
          {notice}
        </div>
      )}

      {/* Admin Invite / Add Vendor Directly */}
      {isAdmin && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-display font-semibold flex items-center gap-2">
              {mode === 'invite' ? <Link2 className="h-4 w-4 text-slate-500" /> : <Plus className="h-4 w-4 text-slate-500" />}
              {mode === 'invite' ? 'Invite Vendor via VMS Link' : 'Add Vendor Directly'}
            </h2>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMode('invite')}
                className={`rounded-md px-3 py-1 font-medium ${mode === 'invite' ? 'bg-[#0F294A] text-white dark:bg-sky-600' : 'text-slate-600 dark:text-slate-300'}`}
              >
                Send VMS Link
              </button>
              <button
                type="button"
                onClick={() => setMode('direct')}
                className={`rounded-md px-3 py-1 font-medium ${mode === 'direct' ? 'bg-[#0F294A] text-white dark:bg-sky-600' : 'text-slate-600 dark:text-slate-300'}`}
              >
                Add Directly
              </button>
            </div>
          </div>

          <form onSubmit={handleCreateVendor} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <input
                type="text"
                required
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                placeholder="Vendor company name *"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
              <input
                type="text"
                required={mode === 'direct'}
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Primary contact name"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
              <input
                type="email"
                required
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="vendor@partner.in *"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
              <input
                type="number"
                min={1}
                max={50}
                value={userLimit}
                onChange={(e) => setUserLimit(Number(e.target.value))}
                aria-label="Vendor recruiter seat limit"
                title="Maximum recruiter accounts Vendor Admin can invite"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 tabular-nums"
              />
            </div>

            {mode === 'direct' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone (optional)"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
                <input
                  type="text"
                  maxLength={15}
                  value={gstNumber}
                  onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                  placeholder="GSTIN (optional)"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-slate-500">
                {mode === 'invite'
                  ? `Unique single-use link valid 7 days, bound to the invited email, displaying ${company.name}'s name and logo.`
                  : 'Creates an approved vendor record directly under your company.'}
              </p>
              <button
                type="submit"
                disabled={busy || readOnly}
                className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {mode === 'invite' ? 'Generate 7-Day VMS Link' : 'Add Approved Vendor'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Pending VMS Invitations */}
      {vendorInvites.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3 flex items-center justify-between">
            <h2 className="text-sm font-display font-semibold">VMS Invitations ({vendorInvites.length})</h2>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {vendorInvites.map((inv) => {
              const vmsUrl = `${window.location.origin}/?vms=${encodeURIComponent(inv.id)}&company=${encodeURIComponent(company.name)}&email=${encodeURIComponent(inv.contactEmail)}${company.logoUrl ? `&logo=${encodeURIComponent(company.logoUrl)}` : ''}`;
              return (
                <div key={inv.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {inv.vendorName}
                      <span className="ml-2 font-normal text-[11px] capitalize text-slate-500">
                        {inv.status}
                      </span>
                    </p>
                    <p className="text-slate-500">
                      {inv.contactName ? `${inv.contactName} · ` : ''}
                      {inv.contactEmail} · Expires {formatDateIndia(inv.expiresAt)}
                    </p>
                  </div>
                  {inv.status === 'pending' && isAdmin && (
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(vmsUrl);
                          setNotice('Single-use VMS registration link copied to clipboard.');
                        }}
                        className="inline-flex items-center gap-1 text-[#1D4ED8] dark:text-sky-400 font-medium hover:underline"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Copy link
                      </button>
                      <button
                        type="button"
                        disabled={busy || readOnly}
                        onClick={() => void handleInviteAction(inv.id, 'resend_invite')}
                        className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-medium hover:underline"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Resend
                      </button>
                      <button
                        type="button"
                        disabled={busy || readOnly}
                        onClick={() => void handleInviteAction(inv.id, 'cancel_invite')}
                        className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-medium hover:underline"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Vendors Directory */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-display font-semibold">Registered Vendors</h2>
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            {STATUS_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-md px-2.5 py-1 capitalize font-medium ${
                  statusFilter === st
                    ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {st === 'all' ? 'All' : st.replace('_', ' ')}
                {st === 'pending_approval' && pendingCount > 0 ? ` (${pendingCount})` : ''}
              </button>
            ))}
          </div>
        </div>

        {/* Reject Reason Inline Prompt */}
        {rejectingVendorId && (
          <div className="border-b border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 px-5 py-3 text-xs space-y-2">
            <p className="font-semibold text-amber-900 dark:text-amber-200">
              Rejection reason required
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="State why this vendor registration is rejected..."
                className="flex-1 min-w-[220px] rounded border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-950 px-3 py-1.5"
              />
              <button
                type="button"
                disabled={!rejectReason.trim() || busy}
                onClick={() => void handleVendorAction(rejectingVendorId, 'reject', rejectReason)}
                className="rounded bg-red-700 px-3 py-1.5 font-semibold text-white disabled:opacity-40"
              >
                Confirm Reject
              </button>
              <button
                type="button"
                onClick={() => {
                  setRejectingVendorId(null);
                  setRejectReason('');
                }}
                className="rounded border border-slate-300 dark:border-slate-700 px-3 py-1.5"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Suspend Reason Inline Prompt */}
        {suspendingVendorId && (
          <div className="border-b border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 px-5 py-3 text-xs space-y-2">
            <p className="font-semibold text-amber-900 dark:text-amber-200">
              Suspend vendor — access ends immediately; submission history is kept.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="Optional suspension note..."
                className="flex-1 min-w-[220px] rounded border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-950 px-3 py-1.5"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleVendorAction(suspendingVendorId, 'suspend', suspendReason)}
                className="rounded bg-amber-700 px-3 py-1.5 font-semibold text-white"
              >
                Suspend Now
              </button>
              <button
                type="button"
                onClick={() => {
                  setSuspendingVendorId(null);
                  setSuspendReason('');
                }}
                className="rounded border border-slate-300 dark:border-slate-700 px-3 py-1.5"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {filteredVendors.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500">
            No vendors match this filter yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Vendor</th>
                  <th className="px-4 py-3 font-medium">Contact</th>
                  <th className="px-4 py-3 font-medium">Tax / Terms</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Recruiter Seats</th>
                  {isAdmin && <th className="px-5 py-3 font-medium text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredVendors.map((v) => {
                  const active = v.status === 'active' || v.status === 'approved';
                  return (
                    <tr key={v.id}>
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{v.vendorName}</p>
                        {v.city && <p className="text-[11px] text-slate-500">{v.city}{v.state ? `, ${v.state}` : ''}</p>}
                      </td>
                      <td className="px-4 py-3.5">
                        <p>{v.contactName || '—'}</p>
                        <p className="text-slate-500">{v.contactEmail}</p>
                      </td>
                      <td className="px-4 py-3.5 text-[11px] text-slate-600 dark:text-slate-400">
                        {v.gstNumber ? <p className="font-mono">GST: {v.gstNumber}</p> : <p>GST: —</p>}
                        {v.panNumber && <p className="font-mono">PAN: {v.panNumber}</p>}
                        {v.termsAcceptedAt && <p className="text-emerald-700 dark:text-emerald-400">Terms accepted</p>}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold capitalize ${
                            active
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : v.status === 'pending_approval'
                                ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                : v.status === 'suspended' || v.status === 'rejected'
                                  ? 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {v.status === 'active' ? 'Approved' : v.status.replace('_', ' ')}
                        </span>
                        {v.rejectionReason && (
                          <p className="mt-1 text-[10px] text-red-700 dark:text-red-400">{v.rejectionReason}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums">
                        {v.activeUserCount || 0} / {v.userLimit || 5}
                      </td>
                      {isAdmin && (
                        <td className="px-5 py-3.5 text-right space-x-2 whitespace-nowrap">
                          {v.status === 'pending_approval' && (
                            <>
                              <button
                                type="button"
                                disabled={busy || readOnly}
                                onClick={() => void handleVendorAction(v.id, 'approve')}
                                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium hover:underline"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                              </button>
                              <button
                                type="button"
                                disabled={busy || readOnly}
                                onClick={() => {
                                  setRejectingVendorId(v.id);
                                  setRejectReason('');
                                }}
                                className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-medium hover:underline"
                              >
                                <XCircle className="h-3.5 w-3.5" /> Reject
                              </button>
                            </>
                          )}
                          {active && (
                            <button
                              type="button"
                              disabled={busy || readOnly}
                              onClick={() => {
                                setSuspendingVendorId(v.id);
                                setSuspendReason('');
                              }}
                              className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium hover:underline"
                            >
                              <ShieldOff className="h-3.5 w-3.5" /> Suspend
                            </button>
                          )}
                          {v.status === 'suspended' && (
                            <button
                              type="button"
                              disabled={busy || readOnly}
                              onClick={() => void handleVendorAction(v.id, 'reactivate')}
                              className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium hover:underline"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Reactivate
                            </button>
                          )}
                          {v.status !== 'removed' && (
                            <button
                              type="button"
                              disabled={busy || readOnly}
                              onClick={() => {
                                if (window.confirm(`Remove "${v.vendorName}"? Their access ends immediately and past submissions are preserved.`)) {
                                  void handleVendorAction(v.id, 'remove');
                                }
                              }}
                              className="inline-flex items-center gap-1 text-slate-500 hover:text-red-700 dark:hover:text-red-400 font-medium"
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Remove
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
