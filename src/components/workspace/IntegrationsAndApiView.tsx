import React, { useEffect, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  Code2,
  Copy,
  KeyRound,
  Lock,
  Plug,
  RefreshCw,
  Send,
  Trash2,
  Webhook,
} from 'lucide-react';
import { BRAND } from '../../config/brand';
import { db, functions } from '../../lib/firebase';
import { formatDateIndia } from '../../lib/indiaFormat';
import { validateWebhookTargetUrl } from '../../lib/integrationsEngine';
import {
  API_KEY_SCOPE_META,
  INTEGRATION_CATALOG,
  INTEGRATION_PATHS,
  WEBHOOK_EVENTS,
  type ApiKeyRecord,
  type ApiKeyScope,
  type ApiUsageLogRecord,
  type IntegrationConnectionRecord,
  type IntegrationProviderId,
  type JobBoardAdapterConfig,
  type ScheduledExportRecord,
  type WebhookDeliveryLogRecord,
  type WebhookEventType,
  type WebhookSubscriptionRecord,
} from '../../types/integrations';
import type { CompanyRecord } from '../../types/vakya';
import { Modal } from '../Modal';

interface IntegrationsAndApiViewProps {
  company: CompanyRecord;
  readOnly: boolean;
}

type DevTab = 'keys' | 'webhooks' | 'integrations' | 'docs';

export const IntegrationsAndApiView: React.FC<IntegrationsAndApiViewProps> = ({ company, readOnly }) => {
  const cid = company.companyId;
  const [tab, setTab] = useState<DevTab>('keys');
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [usageLogs, setUsageLogs] = useState<ApiUsageLogRecord[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookSubscriptionRecord[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDeliveryLogRecord[]>([]);
  const [connections, setConnections] = useState<IntegrationConnectionRecord[]>([]);
  const [exportsList, setExportsList] = useState<ScheduledExportRecord[]>([]);
  const [adapters, setAdapters] = useState<JobBoardAdapterConfig[]>([]);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [oneTimeSecretModal, setOneTimeSecretModal] = useState<{ title: string; value: string; note: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // API key form
  const [keyName, setKeyName] = useState('');
  const [keyScopes, setKeyScopes] = useState<ApiKeyScope[]>(['candidates:read', 'leads:write']);
  const [keyRateLimit, setKeyRateLimit] = useState(60);
  const [keyIpAllow, setKeyIpAllow] = useState('');

  // Webhook form
  const [whName, setWhName] = useState('');
  const [whUrl, setWhUrl] = useState('');
  const [whEvents, setWhEvents] = useState<WebhookEventType[]>(['candidate.created', 'lead.created']);

  // Connect Integration Modal
  const [connectProvider, setConnectProvider] = useState<IntegrationProviderId | null>(null);
  const [connLabel, setConnLabel] = useState('');
  const [connSecret, setConnSecret] = useState('');
  const [connSenderId, setConnSenderId] = useState('');

  // Scheduled Export form
  const [expName, setExpName] = useState('');
  const [expDataset, setExpDataset] = useState<ScheduledExportRecord['dataset']>('candidates');
  const [expFormat, setExpFormat] = useState<ScheduledExportRecord['format']>('google_sheets');
  const [expFreq, setExpFreq] = useState<ScheduledExportRecord['frequency']>('weekly');
  const [expDest, setExpDest] = useState('');

  useEffect(() => {
    const unsubs = [
      onSnapshot(collection(db, INTEGRATION_PATHS.apiKeysCol(cid)), (s) => setApiKeys(s.docs.map((d) => ({ ...(d.data() as ApiKeyRecord), id: d.id }))), () => {}),
      onSnapshot(collection(db, INTEGRATION_PATHS.apiUsageCol(cid)), (s) => {
        const list = s.docs.map((d) => ({ ...(d.data() as ApiUsageLogRecord), id: d.id }));
        list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setUsageLogs(list.slice(0, 50));
      }, () => {}),
      onSnapshot(collection(db, INTEGRATION_PATHS.webhooksCol(cid)), (s) => setWebhooks(s.docs.map((d) => ({ ...(d.data() as WebhookSubscriptionRecord), id: d.id }))), () => {}),
      onSnapshot(collection(db, INTEGRATION_PATHS.webhookDeliveriesCol(cid)), (s) => {
        const list = s.docs.map((d) => ({ ...(d.data() as WebhookDeliveryLogRecord), id: d.id }));
        list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setDeliveries(list.slice(0, 50));
      }, () => {}),
      onSnapshot(collection(db, INTEGRATION_PATHS.connectionsCol(cid)), (s) => setConnections(s.docs.map((d) => ({ ...(d.data() as IntegrationConnectionRecord), id: d.id as IntegrationProviderId }))), () => {}),
      onSnapshot(collection(db, INTEGRATION_PATHS.scheduledExportsCol(cid)), (s) => setExportsList(s.docs.map((d) => ({ ...(d.data() as ScheduledExportRecord), id: d.id }))), () => {}),
      onSnapshot(collection(db, INTEGRATION_PATHS.jobBoardAdaptersCol(cid)), (s) => setAdapters(s.docs.map((d) => ({ ...(d.data() as JobBoardAdapterConfig), id: d.id }))), () => {}),
    ];
    return () => unsubs.forEach((u) => u());
  }, [cid]);

  const toggleScope = (sc: ApiKeyScope) =>
    setKeyScopes((prev) => (prev.includes(sc) ? prev.filter((x) => x !== sc) : [...prev, sc]));

  const toggleEvent = (ev: WebhookEventType) =>
    setWhEvents((prev) => (prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev]));

  const copyText = (val: string) => {
    void navigator.clipboard?.writeText(val);
    setFeedback({ type: 'ok', text: 'Copied to clipboard.' });
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim() || keyScopes.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const fn = httpsCallable<
        { name: string; scopes: ApiKeyScope[]; rateLimitPerMinute: number; ipAllowList: string[] },
        { ok: boolean; apiKey: string; keyPrefix: string }
      >(functions, 'createCompanyApiKey');
      const res = await fn({
        name: keyName.trim(),
        scopes: keyScopes,
        rateLimitPerMinute: keyRateLimit,
        ipAllowList: keyIpAllow.split(',').map((s) => s.trim()).filter(Boolean),
      });
      setOneTimeSecretModal({
        title: 'Copy Your New API Key Now',
        value: res.data.apiKey,
        note: 'For security, Vakya stores only a SHA-256 hash. This full key will never be shown again.',
      });
      setKeyName('');
      setKeyIpAllow('');
    } catch {
      setFeedback({
        type: 'info',
        text: 'Creating live API keys runs exclusively inside Cloud Functions. Deploy `/functions` to mint hashed keys.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRotateKey = async (keyId: string) => {
    setBusy(true);
    try {
      const fn = httpsCallable<{ keyId: string }, { ok: boolean; apiKey: string }>(functions, 'rotateCompanyApiKey');
      const res = await fn({ keyId });
      setOneTimeSecretModal({
        title: 'API Key Rotated — Copy New Secret',
        value: res.data.apiKey,
        note: 'The previous key has been deactivated immediately. Update your integrations with this new key.',
      });
    } catch {
      setFeedback({ type: 'info', text: 'Key rotation requires deployed Cloud Functions.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    setBusy(true);
    try {
      await httpsCallable(functions, 'revokeCompanyApiKey')({ keyId });
      setFeedback({ type: 'ok', text: 'API key revoked immediately.' });
    } catch {
      setFeedback({ type: 'info', text: 'Key revocation requires deployed Cloud Functions.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateWebhookTargetUrl(whUrl);
    if (!check.valid) {
      setFeedback({ type: 'err', text: check.reason || 'Invalid webhook URL.' });
      return;
    }
    setBusy(true);
    try {
      const fn = httpsCallable<
        { name: string; url: string; events: WebhookEventType[] },
        { ok: boolean; signingSecret: string }
      >(functions, 'createCompanyWebhook');
      const res = await fn({ name: whName.trim(), url: check.normalizedUrl!, events: whEvents });
      setOneTimeSecretModal({
        title: 'Copy Your Webhook Signing Secret',
        value: res.data.signingSecret,
        note: 'Use this secret to verify X-Vakya-Signature (HMAC-SHA256). It is stored encrypted in the server vault and never shown again.',
      });
      setWhName('');
      setWhUrl('');
    } catch {
      setFeedback({ type: 'info', text: 'Webhook creation and encrypted signing require the live backend service and vault key to be configured.' });
    } finally {
      setBusy(false);
    }
  };

  const handleTestWebhook = async (webhookId: string) => {
    setBusy(true);
    try {
      const res = await httpsCallable<{ webhookId: string }, { ok: boolean; httpStatus?: number }>(
        functions,
        'testCompanyWebhook'
      )({ webhookId });
      setFeedback({
        type: res.data.ok ? 'ok' : 'err',
        text: res.data.ok
          ? `Test webhook delivered (HTTP ${res.data.httpStatus}).`
          : `Test delivery failed (HTTP ${res.data.httpStatus || 'network error'}). Scheduled for retry.`,
      });
    } catch {
      setFeedback({ type: 'info', text: 'Webhook test delivery requires deployed Cloud Functions.' });
    } finally {
      setBusy(false);
    }
  };

  const handleConnectIntegration = async () => {
    if (!connectProvider || !connSecret.trim()) return;
    setBusy(true);
    try {
      await httpsCallable(functions, 'connectCompanyIntegration')({
        providerId: connectProvider,
        accountLabel: connLabel.trim(),
        secretToken: connSecret.trim(),
        senderId: connSenderId.trim(),
      });
      setConnectProvider(null);
      setConnLabel('');
      setConnSecret('');
      setConnSenderId('');
      setFeedback({ type: 'ok', text: 'Integration connected securely. Token encrypted in server vault.' });
    } catch {
      setFeedback({ type: 'info', text: 'Connecting integrations encrypts tokens on the server once the backend service and vault key are configured.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnectIntegration = async (providerId: IntegrationProviderId) => {
    setBusy(true);
    try {
      await httpsCallable(functions, 'disconnectCompanyIntegration')({ providerId });
      setFeedback({ type: 'ok', text: 'Integration disconnected and encrypted credentials removed.' });
    } catch {
      setFeedback({ type: 'info', text: 'Disconnecting encrypted tokens requires deployed Cloud Functions.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAddScheduledExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expName.trim() || !expDest.trim()) return;
    const nowIso = new Date().toISOString();
    await addDoc(collection(db, INTEGRATION_PATHS.scheduledExportsCol(cid)), {
      companyId: cid,
      name: expName.trim(),
      dataset: expDataset,
      format: expFormat,
      frequency: expFreq,
      targetDestination: expDest.trim(),
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setExpName('');
    setExpDest('');
    setFeedback({ type: 'ok', text: 'Scheduled export saved.' });
  };

  const apiBaseUrl = `https://asia-south1-<project-id>.cloudfunctions.net/apiV1`;

  return (
    <div className="space-y-6 max-w-6xl text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold">API, Webhooks &amp; Integrations</h1>
          <p className="text-slate-500 dark:text-slate-400">
            Connect {company.name} securely with external tools using scoped keys, signed webhooks, and encrypted tokens.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
          <Lock className="h-3.5 w-3.5" /> Tokens encrypted server-side
        </span>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2">
        {[
          { id: 'keys' as const, label: 'API Keys & Usage', icon: KeyRound },
          { id: 'webhooks' as const, label: 'Webhooks & Logs', icon: Webhook },
          { id: 'integrations' as const, label: 'Integrations', icon: Plug },
          { id: 'docs' as const, label: 'API Docs & Zapier', icon: Code2 },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-medium ${
                tab === t.id
                  ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-2.5 ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200'
              : feedback.type === 'err'
              ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200'
              : 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* TAB 1: API KEYS */}
      {tab === 'keys' && (
        <div className="space-y-5">
          {!readOnly && (
            <form onSubmit={(e) => void handleCreateKey(e)} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <h2 className="text-sm font-display font-semibold">Create Scoped API Key</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="Key name (e.g. Zapier Leads)" required className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                <input type="number" min={1} max={600} value={keyRateLimit} onChange={(e) => setKeyRateLimit(Number(e.target.value))} placeholder="Req / min" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 tabular-nums" />
                <input value={keyIpAllow} onChange={(e) => setKeyIpAllow(e.target.value)} placeholder="IP allow-list (optional, CIDR/CSV)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {API_KEY_SCOPE_META.map((sc) => (
                  <label key={sc.key} className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={keyScopes.includes(sc.key)} onChange={() => toggleScope(sc.key)} />
                    <span>{sc.label}</span>
                  </label>
                ))}
              </div>
              <button type="submit" disabled={busy || keyScopes.length === 0} className="rounded-lg bg-[#0F294A] px-4 py-2 text-white font-semibold disabled:opacity-50">
                Generate API Key
              </button>
            </form>
          )}

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 font-display font-semibold text-sm">
              API Keys ({apiKeys.length})
            </div>
            <table className="w-full text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Name / Prefix</th>
                  <th className="px-4 py-2.5">Scopes</th>
                  <th className="px-4 py-2.5">Rate / IP</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {apiKeys.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">No API keys created yet.</td></tr>
                ) : (
                  apiKeys.map((k) => (
                    <tr key={k.id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold">{k.name}</p>
                        <p className="font-mono text-[11px] text-slate-500">{k.keyPrefix}••••</p>
                      </td>
                      <td className="px-4 py-3">{k.scopes.join(', ')}</td>
                      <td className="px-4 py-3 tabular-nums">{k.rateLimitPerMinute}/min · {k.ipAllowList?.length ? k.ipAllowList.join(', ') : 'Any IP'}</td>
                      <td className="px-4 py-3 capitalize font-medium">{k.status}</td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        {k.status === 'active' && (
                          <>
                            <button type="button" onClick={() => void handleRotateKey(k.id)} className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 hover:underline">
                              <RefreshCw className="h-3 w-3" /> Rotate
                            </button>
                            <button type="button" onClick={() => void handleRevokeKey(k.id)} className="text-red-600 hover:underline">
                              Revoke
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 font-display font-semibold text-sm">
              Recent API Usage Logs ({usageLogs.length})
            </div>
            {usageLogs.length === 0 ? (
              <p className="p-6 text-center text-slate-500">No API requests recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {usageLogs.map((u) => (
                  <div key={u.id} className="px-5 py-2.5 flex items-center justify-between gap-3">
                    <span className="font-mono">{u.method} {u.path} · {u.keyPrefix}</span>
                    <span className="tabular-nums text-slate-500">HTTP {u.statusCode} · {u.latencyMs}ms · {formatDateIndia(u.createdAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: WEBHOOKS */}
      {tab === 'webhooks' && (
        <div className="space-y-5">
          {!readOnly && (
            <form onSubmit={(e) => void handleCreateWebhook(e)} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <h2 className="text-sm font-display font-semibold">Register Outgoing Webhook (HTTPS Only)</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input value={whName} onChange={(e) => setWhName(e.target.value)} placeholder="Webhook name (e.g. Make CRM Sync)" required className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                <input type="url" value={whUrl} onChange={(e) => setWhUrl(e.target.value)} placeholder="https://hooks.example.com/vakya" required className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                {WEBHOOK_EVENTS.filter((e) => e !== 'webhook.test').map((ev) => (
                  <label key={ev} className="inline-flex items-center gap-1.5 cursor-pointer font-mono text-[11px]">
                    <input type="checkbox" checked={whEvents.includes(ev)} onChange={() => toggleEvent(ev)} />
                    {ev}
                  </label>
                ))}
              </div>
              <button type="submit" disabled={busy || whEvents.length === 0} className="rounded-lg bg-[#0F294A] px-4 py-2 text-white font-semibold">
                Save Webhook Endpoint
              </button>
            </form>
          )}

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
            <div className="px-5 py-3.5 font-display font-semibold text-sm">Registered Webhooks ({webhooks.length})</div>
            {webhooks.length === 0 ? (
              <p className="p-6 text-center text-slate-500">No webhooks configured yet.</p>
            ) : (
              webhooks.map((w) => (
                <div key={w.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">{w.name} <span className="font-mono font-normal text-slate-500">{w.url}</span></p>
                    <p className="text-[11px] text-slate-500">{w.events.join(' · ')} · Failures: {w.failureCount}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => void handleTestWebhook(w.id)} className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-3 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800">
                      <Send className="h-3 w-3" /> Send Test
                    </button>
                    <button type="button" onClick={() => void httpsCallable(functions, 'deleteCompanyWebhook')({ webhookId: w.id })} className="text-red-600 p-1.5" aria-label="Delete webhook">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 font-display font-semibold text-sm">
              Delivery &amp; Retry Log ({deliveries.length})
            </div>
            {deliveries.length === 0 ? (
              <p className="p-6 text-center text-slate-500">No deliveries logged yet.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {deliveries.map((d) => (
                  <div key={d.id} className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span><strong>{d.event}</strong> → {d.webhookName} (Attempt {d.attempt}/{d.maxAttempts})</span>
                    <span className="capitalize text-slate-500 tabular-nums">
                      {d.status.replace('_', ' ')} {d.httpStatus ? `· HTTP ${d.httpStatus}` : ''} {d.nextRetryAt ? `· Retry ${formatDateIndia(d.nextRetryAt)}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: INTEGRATIONS */}
      {tab === 'integrations' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {INTEGRATION_CATALOG.map((item) => {
              const conn = connections.find((c) => c.providerId === item.id);
              const isConnected = conn?.status === 'connected';
              return (
                <div key={item.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-display font-semibold">{item.name}</h3>
                      <span className={`text-[11px] font-medium ${isConnected ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}`}>
                        {isConnected ? 'Connected' : 'Not connected'}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">{item.description}</p>
                    <p className="text-[11px] text-slate-500">{item.requiredSecretsNote}</p>
                    {isConnected && conn?.accountLabel && (
                      <p className="text-[11px] font-medium text-slate-700 dark:text-slate-300">Account: {conn.accountLabel}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {item.authMode === 'webhook_api' ? (
                      <button type="button" onClick={() => setTab('docs')} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium">
                        View Setup Guide
                      </button>
                    ) : isConnected ? (
                      <button type="button" disabled={busy} onClick={() => void handleDisconnectIntegration(item.id)} className="rounded-lg border border-red-300 dark:border-red-800 px-3 py-1.5 font-medium text-red-700 dark:text-red-400">
                        Disconnect &amp; Remove Token
                      </button>
                    ) : (
                      <button type="button" disabled={readOnly} onClick={() => { setConnectProvider(item.id); setConnLabel(''); setConnSecret(''); setConnSenderId(''); }} className="rounded-lg bg-[#0F294A] px-3 py-1.5 font-semibold text-white disabled:opacity-50">
                        Connect
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Scheduled Exports & Job Board Adapter Framework */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form onSubmit={(e) => void handleAddScheduledExport(e)} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h2 className="text-sm font-display font-semibold">Scheduled Exports (Google Sheets &amp; Excel)</h2>
              <input value={expName} onChange={(e) => setExpName(e.target.value)} placeholder="Export name" required className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5" />
              <div className="grid grid-cols-3 gap-2">
                <select value={expDataset} onChange={(e) => setExpDataset(e.target.value as ScheduledExportRecord['dataset'])} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5">
                  <option value="candidates">Candidates</option>
                  <option value="submissions">Submissions</option>
                  <option value="leads">Leads</option>
                  <option value="deals">Deals</option>
                  <option value="employees">Employees</option>
                </select>
                <select value={expFormat} onChange={(e) => setExpFormat(e.target.value as ScheduledExportRecord['format'])} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5">
                  <option value="google_sheets">Google Sheets</option>
                  <option value="excel">Excel (.xlsx)</option>
                </select>
                <select value={expFreq} onChange={(e) => setExpFreq(e.target.value as ScheduledExportRecord['frequency'])} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5">
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </div>
              <input value={expDest} onChange={(e) => setExpDest(e.target.value)} placeholder="Sheet ID or recipient email" required className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5" />
              <button type="submit" className="rounded-lg bg-[#0F294A] px-4 py-1.5 text-white font-semibold">Save Schedule</button>
              {exportsList.map((ex) => (
                <div key={ex.id} className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between">
                  <span><strong>{ex.name}</strong> · {ex.dataset} ({ex.format}, {ex.frequency})</span>
                  <button type="button" onClick={() => void deleteDoc(doc(db, INTEGRATION_PATHS.scheduledExportDoc(cid, ex.id)))} className="text-red-600">Remove</button>
                </div>
              ))}
            </form>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h2 className="text-sm font-display font-semibold">Job Board Posting &amp; Resume Import Adapters</h2>
              <p className="text-slate-500">
                Pluggable adapter framework ready for external job boards. Connect specific board feeds later without changing ATS workflows.
              </p>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {(adapters.length > 0
                  ? adapters
                  : [
                      { id: 'custom_feed', companyId: cid, boardKey: 'custom_feed', displayName: 'Generic JSON/XML Job Feed', supportsPosting: true, supportsResumeImport: true, status: 'ready_to_connect', updatedAt: '' },
                      { id: 'board_placeholder_1', companyId: cid, boardKey: 'naukri', displayName: 'India Job Board Adapter Slot 1', supportsPosting: true, supportsResumeImport: true, status: 'ready_to_connect', updatedAt: '' },
                      { id: 'board_placeholder_2', companyId: cid, boardKey: 'linkedin', displayName: 'Global Job Board Adapter Slot 2', supportsPosting: true, supportsResumeImport: true, status: 'ready_to_connect', updatedAt: '' },
                    ]
                ).map((ad) => (
                  <div key={ad.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <p className="font-semibold">{ad.displayName}</p>
                      <p className="text-[11px] text-slate-500">Post jobs &amp; import resumes</p>
                    </div>
                    <span className="capitalize text-[11px] text-slate-500">{ad.status.replace(/_/g, ' ')}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: API DOCS & ZAPIER/MAKE */}
      {tab === 'docs' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div>
            <h2 className="text-base font-display font-bold">{BRAND.PRODUCT_NAME} REST API v1 Reference</h2>
            <p className="text-slate-500 mt-0.5">Every request is strictly bound to your API key&apos;s company — cross-company access is always denied.</p>
          </div>

          <div className="space-y-2">
            <p className="font-semibold">Authentication Test (Zapier / Make)</p>
            <pre className="rounded-lg bg-slate-950 text-slate-100 p-3.5 overflow-x-auto text-[11px] font-mono">
{`curl -H "Authorization: Bearer vk_live_YOUR_KEY" \\
  ${apiBaseUrl}/v1/me`}
            </pre>
          </div>

          <div className="space-y-2">
            <p className="font-semibold">Create a Lead (scope: leads:write)</p>
            <pre className="rounded-lg bg-slate-950 text-slate-100 p-3.5 overflow-x-auto text-[11px] font-mono">
{`curl -X POST -H "Authorization: Bearer vk_live_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"fullName":"Priya Sharma","email":"priya@acme.in","phone":"9876543210","dpdpConsentGranted":true}' \\
  ${apiBaseUrl}/v1/leads`}
            </pre>
          </div>

          <div className="space-y-2">
            <p className="font-semibold">Endpoints</p>
            <ul className="space-y-1 font-mono text-[11px] text-slate-700 dark:text-slate-300">
              <li>GET  /v1/me — Verify key &amp; scopes</li>
              <li>GET  /v1/candidates  (candidates:read) · POST /v1/candidates (candidates:write)</li>
              <li>GET  /v1/leads       (leads:read)      · POST /v1/leads      (leads:write)</li>
              <li>GET  /v1/deals       (deals:read)</li>
              <li>GET  /v1/employees   (employees:read — non-sensitive directory only)</li>
              <li>GET  /v1/webhooks    (webhooks:read)</li>
            </ul>
          </div>

          <div className="space-y-2">
            <p className="font-semibold">Verifying Webhook Signatures</p>
            <p className="text-slate-600 dark:text-slate-400">
              Each delivery includes <code>X-Vakya-Signature: t=&lt;unix&gt;,v1=&lt;hmac_sha256&gt;</code>. Compute HMAC-SHA256 over <code>{`\${t}.\${rawBody}`}</code> using your webhook signing secret and compare with constant-time equality.
            </p>
          </div>
        </div>
      )}

      {/* Connect Integration Modal */}
      <Modal
        open={Boolean(connectProvider)}
        onClose={() => setConnectProvider(null)}
        title={`Connect ${INTEGRATION_CATALOG.find((c) => c.id === connectProvider)?.name || ''}`}
        subtitle="Credentials are encrypted server-side and never readable from the browser."
      >
        <div className="space-y-3 text-xs">
          <input value={connLabel} onChange={(e) => setConnLabel(e.target.value)} placeholder="Account label (e.g. hr@company.in)" className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
          <input type="password" value={connSecret} onChange={(e) => setConnSecret(e.target.value)} placeholder="API token or OAuth refresh token" className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
          {(connectProvider === 'sms_provider' || connectProvider === 'whatsapp_business') && (
            <input value={connSenderId} onChange={(e) => setConnSenderId(e.target.value)} placeholder="Sender ID / Phone Number ID (optional)" className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setConnectProvider(null)} className="rounded border border-slate-300 px-3 py-1.5">Cancel</button>
            <button type="button" disabled={busy || !connSecret.trim()} onClick={() => void handleConnectIntegration()} className="rounded bg-[#0F294A] px-4 py-1.5 text-white font-semibold disabled:opacity-50">
              Encrypt &amp; Connect
            </button>
          </div>
        </div>
      </Modal>

      {/* One-time Secret Display Modal */}
      <Modal
        open={Boolean(oneTimeSecretModal)}
        onClose={() => setOneTimeSecretModal(null)}
        title={oneTimeSecretModal?.title || ''}
        subtitle={oneTimeSecretModal?.note}
      >
        {oneTimeSecretModal && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3">
              <code className="flex-1 break-all font-mono text-xs">{oneTimeSecretModal.value}</code>
              <button type="button" onClick={() => copyText(oneTimeSecretModal.value)} className="inline-flex items-center gap-1 rounded bg-[#0F294A] px-2.5 py-1.5 text-white text-xs">
                <Copy className="h-3.5 w-3.5" /> Copy
              </button>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setOneTimeSecretModal(null)} className="rounded border border-slate-300 px-4 py-1.5 text-xs">
                Done
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
