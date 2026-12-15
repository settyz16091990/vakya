import React, { useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { CheckCircle2, Copy, Link2, ShieldOff, XCircle } from 'lucide-react';
import { functions } from '../../lib/firebase';
import { formatDateIndia, isValidEmail, normalizeEmail } from '../../lib/indiaFormat';
import type { AuthClaims, CompanyRecord, VendorInviteRecord, VendorRecord } from '../../types/vakya';

interface VendorsViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  readOnly: boolean;
  vendors: VendorRecord[];
  vendorInvites: VendorInviteRecord[];
}

export const VendorsView: React.FC<VendorsViewProps> = ({
  company,
  claims,
  readOnly,
  vendors,
  vendorInvites,
}) => {
  const isAdmin = claims.role === 'company_admin';
  const isVendor = claims.role === 'vendor_admin' || claims.role === 'vendor_user';

  const [vendorName, setVendorName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [userLimit, setUserLimit] = useState(5);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSendVmsInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const norm = normalizeEmail(contactEmail);
    if (!vendorName.trim() || !isValidEmail(norm)) {
      setNotice('Enter a valid vendor organization name and contact email.');
      return;
    }
    setBusy(true);
    try {
      const fn = httpsCallable(functions, 'manageVendor');
      await fn({
        action: 'invite_vms',
        vendorName: vendorName.trim(),
        contactEmail: norm,
        userLimit,
      });
      setNotice(`Single-use VMS invitation link generated for ${norm} (valid for 7 days).`);
      setVendorName('');
      setContactEmail('');
    } catch {
      setNotice('Vendor VMS links are issued securely via Vakya Cloud Functions.');
    } finally {
      setBusy(false);
    }
  };

  const handleVendorAction = async (vendorId: string, action: 'approve' | 'reject' | 'suspend') => {
    setNotice(null);
    setBusy(true);
    try {
      const fn = httpsCallable(functions, 'manageVendor');
      await fn({ action, vendorId });
      setNotice(`Vendor status updated (${action}).`);
    } catch {
      setNotice('Vendor approval and suspension execute via Vakya Cloud Functions.');
    } finally {
      setBusy(false);
    }
  };

  if (isVendor) {
    const myVendor = vendors.find((v) => v.id === claims.vendorId);
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2">
          <h1 className="text-xl font-display font-bold">
            Vendor Portal — {myVendor?.vendorName || 'Partner Account'}
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Scoped exclusively to {company.name}. You can view only tasks, documents, and future module records explicitly shared with your vendor organization.
          </p>
          {myVendor && (
            <p className="text-xs text-slate-500 pt-2 tabular-nums">
              Vendor team seats: {myVendor.activeUserCount} of {myVendor.userLimit} used · Status: {myVendor.status}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-display font-bold">Vendors &amp; VMS Framework</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {vendors.length} of {company.limits?.vendors || 0} vendors used · Vendors belong strictly to {company.name}
        </p>
      </div>

      {notice && (
        <div role="status" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-sm">
          {notice}
        </div>
      )}

      {isAdmin && (
        <form
          onSubmit={handleSendVmsInvite}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
        >
          <h2 className="text-base font-display font-semibold flex items-center gap-2">
            <Link2 className="h-4 w-4 text-slate-500" />
            Send Vendor VMS Registration Link
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="Vendor company name"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
            <input
              type="email"
              required
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="vendor@partner.in"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
            <input
              type="number"
              min={1}
              max={50}
              value={userLimit}
              onChange={(e) => setUserLimit(Number(e.target.value))}
              aria-label="Vendor user seat limit"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm tabular-nums"
            />
            <button
              type="submit"
              disabled={busy || readOnly}
              className="rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173B6B] disabled:opacity-50"
            >
              Generate 7-Day VMS Link
            </button>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            The vendor registers on a dedicated page displaying {company.name}&apos;s logo and name, verifies their email, and awaits your approval.
          </p>
        </form>
      )}

      {/* Pending VMS Invitations */}
      {vendorInvites.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="border-b border-slate-200 dark:border-slate-800 px-6 py-3.5">
            <h2 className="text-sm font-display font-semibold">Pending VMS Invitations</h2>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {vendorInvites.map((inv) => {
              const vmsUrl = `${window.location.origin}/?vms=${encodeURIComponent(inv.id)}&company=${encodeURIComponent(company.name)}&email=${encodeURIComponent(inv.contactEmail)}`;
              return (
                <div key={inv.id} className="px-6 py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-medium">{inv.vendorName}</p>
                    <p className="text-slate-500">{inv.contactEmail} · Expires {formatDateIndia(inv.expiresAt)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(vmsUrl);
                      setNotice('VMS link copied to clipboard.');
                    }}
                    className="inline-flex items-center gap-1 text-[#1D4ED8] dark:text-sky-400 font-medium hover:underline"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy VMS Link
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Vendors Table */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="border-b border-slate-200 dark:border-slate-800 px-6 py-4">
          <h2 className="text-base font-display font-semibold">Registered Vendors</h2>
        </div>
        {vendors.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
            No vendors connected yet. Send a VMS invitation link above to onboard your first vendor partner.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-6 py-3 font-medium">Vendor</th>
                  <th className="px-4 py-3 font-medium">Contact</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Seats</th>
                  {isAdmin && <th className="px-6 py-3 font-medium text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {vendors.map((v) => (
                  <tr key={v.id}>
                    <td className="px-6 py-3.5 font-medium">{v.vendorName}</td>
                    <td className="px-4 py-3.5">
                      <p>{v.contactName}</p>
                      <p className="text-slate-500">{v.contactEmail}</p>
                    </td>
                    <td className="px-4 py-3.5 capitalize font-medium">{v.status.replace('_', ' ')}</td>
                    <td className="px-4 py-3.5 text-right tabular-nums">
                      {v.activeUserCount} / {v.userLimit}
                    </td>
                    {isAdmin && (
                      <td className="px-6 py-3.5 text-right space-x-2 whitespace-nowrap">
                        {v.status === 'pending_approval' && (
                          <>
                            <button type="button" onClick={() => void handleVendorAction(v.id, 'approve')} className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium hover:underline">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                            </button>
                            <button type="button" onClick={() => void handleVendorAction(v.id, 'reject')} className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-medium hover:underline">
                              <XCircle className="h-3.5 w-3.5" /> Reject
                            </button>
                          </>
                        )}
                        {v.status === 'active' && (
                          <button type="button" onClick={() => void handleVendorAction(v.id, 'suspend')} className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium hover:underline">
                            <ShieldOff className="h-3.5 w-3.5" /> Suspend
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
