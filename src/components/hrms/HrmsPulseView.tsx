import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import {
  Award,
  Heart,
  Lock,
  Plus,
  Send,
  ShieldCheck,
  Smile,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import {
  aggregateSurveyResults,
  ANONYMOUS_SURVEY_MIN_RESPONSES,
  sanitizeAnonymousSurveyResponse,
} from '../../lib/hrmsPhase3cEngine';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsEmployeeRecord,
  type HrmsKudosRecord,
  type HrmsSurveyQuestion,
  type HrmsSurveyRecord,
  type HrmsSurveyResponseRecord,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../../types/vakya';

interface HrmsPulseViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  employees: HrmsEmployeeRecord[];
  surveys: HrmsSurveyRecord[];
  surveyResponses: HrmsSurveyResponseRecord[];
  kudos: HrmsKudosRecord[];
}

const uidGen = (p: string) => `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export const HrmsPulseView: React.FC<HrmsPulseViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  employees,
  surveys,
  surveyResponses,
  kudos,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const isMgr = isAdmin || hasPermission(claims, 'hrms.engagement.manage');

  const [subTab, setSubTab] = useState<'surveys' | 'kudos'>('surveys');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [votedIds, setVotedIds] = useState<Record<string, boolean>>({});
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, Record<string, string | number>>>({});

  // Create survey state
  const [showSurveyForm, setShowSurveyForm] = useState(false);
  const [sTitle, setSTitle] = useState('');
  const [sAnon, setSAnon] = useState(true);
  const [sQ1, setSQ1] = useState('How satisfied are you with your role this month?');
  const [sQ2, setSQ2] = useState('One suggestion to improve our workplace');

  // Kudos form state
  const [kToId, setKToId] = useState('');
  const [kBadge, setKBadge] = useState<HrmsKudosRecord['badge']>('Teamwork');
  const [kMsg, setKMsg] = useState('');

  useEffect(() => {
    let active = true;
    const checkVoted = async () => {
      const next: Record<string, boolean> = {};
      for (const s of surveys) {
        try {
          const snap = await getDoc(doc(db, paths.surveyParticipationDoc(s.id, currentUser.uid)));
          if (snap.exists()) next[s.id] = true;
        } catch {
          // ignore
        }
      }
      if (active) setVotedIds(next);
    };
    checkVoted();
    return () => { active = false; };
  }, [surveys, currentUser.uid, paths]);

  const flash = (msg: string, isErr = false) => {
    if (isErr) { setError(msg); setNotice(''); } else { setNotice(msg); setError(''); }
    setTimeout(() => { setNotice(''); setError(''); }, 4500);
  };

  const handleCreateSurvey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMgr || readOnly || !sTitle.trim()) return;
    const id = uidGen('srv');
    const now = new Date().toISOString();
    const questions: HrmsSurveyQuestion[] = [
      { id: 'q1', text: sQ1.trim(), type: 'scale_5' },
      ...(sQ2.trim() ? [{ id: 'q2', text: sQ2.trim(), type: 'text' as const }] : []),
    ];
    try {
      await setDoc(doc(db, paths.surveyDoc(id)), {
        id,
        companyId,
        title: sTitle.trim(),
        isAnonymous: sAnon,
        status: 'open',
        minResponsesForResults: sAnon ? ANONYMOUS_SURVEY_MIN_RESPONSES : 1,
        questions,
        responseCount: 0,
        createdByName: currentUser.name,
        createdAt: now,
        updatedAt: now,
      } satisfies HrmsSurveyRecord);
      setSTitle(''); setShowSurveyForm(false);
      flash('Pulse survey launched.');
    } catch {
      flash('Could not create survey.', true);
    }
  };

  const handleSubmitSurvey = async (survey: HrmsSurveyRecord) => {
    if (readOnly || votedIds[survey.id]) return;
    const answers = answerDrafts[survey.id] || {};
    if (Object.keys(answers).length === 0) {
      flash('Please answer at least one question before submitting.', true);
      return;
    }
    try {
      // Write duplicate-vote guard ONLY (zero link to response doc ID!)
      await setDoc(doc(db, paths.surveyParticipationDoc(survey.id, currentUser.uid)), {
        companyId,
        surveyId: survey.id,
        responded: true,
      });
      // Write strictly anonymous answer payload (random ID, NO uid/email/employeeId/ownerId/departmentId!)
      const respId = `sr_${Math.random().toString(36).slice(2, 12)}_${Math.random().toString(36).slice(2, 8)}`;
      const cleanPayload = sanitizeAnonymousSurveyResponse({ companyId, surveyId: survey.id, answers });
      await setDoc(doc(db, paths.surveyResponseDoc(respId)), cleanPayload);
      await updateDoc(doc(db, paths.surveyDoc(survey.id)), {
        responseCount: (survey.responseCount || 0) + 1,
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
      setVotedIds((p) => ({ ...p, [survey.id]: true }));
      flash(survey.isAnonymous ? 'Anonymous response recorded. Thank you!' : 'Survey response submitted.');
    } catch {
      flash('Could not submit response. You may have already voted.', true);
    }
  };

  const handleSendKudos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !kToId || !kMsg.trim()) return;
    const emp = employees.find((x) => x.id === kToId);
    if (!emp) return;
    const id = uidGen('kud');
    try {
      await setDoc(doc(db, paths.kudosDoc(id)), {
        id,
        companyId,
        fromUid: currentUser.uid,
        fromName: currentUser.name,
        toEmployeeId: emp.id,
        toEmployeeName: emp.fullName,
        badge: kBadge,
        message: kMsg.trim(),
        likedByUids: [],
        createdAt: new Date().toISOString(),
      } satisfies HrmsKudosRecord);
      setKMsg('');
      flash(`Sent ${kBadge} kudos to ${emp.fullName}!`);
    } catch {
      flash('Could not post kudos.', true);
    }
  };

  const handleToggleLike = async (k: HrmsKudosRecord) => {
    if (readOnly) return;
    const has = k.likedByUids.includes(currentUser.uid);
    const next = has ? k.likedByUids.filter((u) => u !== currentUser.uid) : [...k.likedByUids, currentUser.uid];
    try {
      await updateDoc(doc(db, paths.kudosDoc(k.id)), { likedByUids: next });
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Pulse Surveys &amp; Recognition</h2>
          <p className="text-xs text-slate-500">Anonymous surveys (strictly untraceable, shown only with ≥5 responses) and peer recognition kudos.</p>
        </div>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => setSubTab('surveys')} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${subTab === 'surveys' ? 'bg-[#0F294A] text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>
            <Smile className="h-3.5 w-3.5" /> Pulse Surveys
          </button>
          <button type="button" onClick={() => setSubTab('kudos')} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${subTab === 'kudos' ? 'bg-[#0F294A] text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>
            <Award className="h-3.5 w-3.5" /> Kudos Feed ({kudos.length})
          </button>
        </div>
      </div>

      {notice && <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">{notice}</div>}
      {error && <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">{error}</div>}

      {/* SURVEYS */}
      {subTab === 'surveys' && (
        <div className="space-y-3">
          {isMgr && !readOnly && (
            <div className="flex justify-end">
              <button type="button" onClick={() => setShowSurveyForm((v) => !v)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3 py-1.5 text-xs text-white">
                <Plus className="h-3.5 w-3.5" /> New Pulse Survey
              </button>
            </div>
          )}
          {showSurveyForm && (
            <form onSubmit={handleCreateSurvey} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <input required value={sTitle} onChange={(e) => setSTitle(e.target.value)} placeholder="Survey title (e.g., Monthly Team Pulse)" className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <input required value={sQ1} onChange={(e) => setSQ1(e.target.value)} placeholder="1–5 Rating question" className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <input value={sQ2} onChange={(e) => setSQ2(e.target.value)} placeholder="Optional open text question" className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <div className="flex items-center justify-between text-xs">
                <label className="inline-flex items-center gap-2"><input type="checkbox" checked={sAnon} onChange={(e) => setSAnon(e.target.checked)} /> Anonymous (untraceable; requires ≥5 responses to view results)</label>
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white">Launch</button>
              </div>
            </form>
          )}
          {surveys.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">No pulse surveys launched yet.</div>
          ) : surveys.map((s) => {
            const sResps = surveyResponses.filter((r) => r.surveyId === s.id);
            const agg = aggregateSurveyResults(s, sResps);
            const hasVoted = votedIds[s.id];
            return (
              <div key={s.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold flex items-center gap-1.5">
                      {s.title}
                      {s.isAnonymous && <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 bg-emerald-50 rounded px-1.5 py-0.5"><ShieldCheck className="h-3 w-3" /> Strictly Anonymous</span>}
                    </h3>
                    <p className="text-[11px] text-slate-500">{s.responseCount} response{s.responseCount === 1 ? '' : 's'} • Status: <strong className="capitalize">{s.status}</strong></p>
                  </div>
                </div>

                {/* Employee submission form */}
                {s.status === 'open' && !hasVoted && !readOnly && (
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 p-3 space-y-2.5">
                    {s.questions.map((q) => (
                      <div key={q.id} className="space-y-1">
                        <div className="font-medium">{q.text}</div>
                        {q.type === 'scale_5' ? (
                          <div className="flex gap-1.5">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <button
                                key={n}
                                type="button"
                                onClick={() => setAnswerDrafts((p) => ({ ...p, [s.id]: { ...(p[s.id] || {}), [q.id]: n } }))}
                                className={`h-8 w-8 rounded-lg border text-xs font-semibold ${answerDrafts[s.id]?.[q.id] === n ? 'bg-[#0F294A] text-white border-[#0F294A]' : 'border-slate-300 bg-white dark:bg-slate-900'}`}
                              >
                                {n}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <input
                            value={String(answerDrafts[s.id]?.[q.id] || '')}
                            onChange={(e) => setAnswerDrafts((p) => ({ ...p, [s.id]: { ...(p[s.id] || {}), [q.id]: e.target.value } }))}
                            placeholder="Your response..."
                            className="w-full rounded border border-slate-300 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                          />
                        )}
                      </div>
                    ))}
                    <button type="button" onClick={() => handleSubmitSurvey(s)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F294A] text-white"><Send className="h-3 w-3" /> Submit {s.isAnonymous ? 'Anonymously' : ''}</button>
                  </div>
                )}
                {hasVoted && <div className="text-[11px] text-emerald-700 font-medium">You have already responded to this survey.</div>}

                {/* Aggregate results gated at >= 5 responses for anonymous surveys */}
                {isMgr && (
                  <div className="border-t border-slate-100 dark:border-slate-800 pt-2.5">
                    {!agg.unlocked ? (
                      <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                        <Lock className="h-3.5 w-3.5" />
                        Aggregate results are locked to protect anonymity until at least {agg.requiredCount} responses are received ({agg.responseCount}/{agg.requiredCount}).
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="text-[11px] font-semibold text-slate-600">Aggregate Results ({agg.responseCount} responses)</div>
                        {agg.questionStats.map((qs) => (
                          <div key={qs.questionId} className="rounded bg-slate-50 dark:bg-slate-800/40 p-2.5">
                            <div className="font-medium">{qs.text}</div>
                            {qs.type === 'scale_5' && <div className="text-sm font-bold text-[#0F294A] dark:text-sky-400 mt-0.5">Average: {qs.average} / 5</div>}
                            {qs.type === 'text' && qs.comments?.map((c, idx) => <div key={idx} className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 border-l-2 border-slate-300 pl-2">{c}</div>)}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* KUDOS FEED */}
      {subTab === 'kudos' && (
        <div className="space-y-3">
          {!readOnly && (
            <form onSubmit={handleSendKudos} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 md:grid-cols-4 gap-2">
              <select required value={kToId} onChange={(e) => setKToId(e.target.value)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                <option value="">Recognize colleague...</option>
                {employees.filter((e) => e.status !== 'Exited').map((e) => <option key={e.id} value={e.id}>{e.fullName}</option>)}
              </select>
              <select value={kBadge} onChange={(e) => setKBadge(e.target.value as HrmsKudosRecord['badge'])} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                <option>Teamwork</option><option>Innovation</option><option>Customer Focus</option><option>Ownership</option><option>Leadership</option>
              </select>
              <input required value={kMsg} onChange={(e) => setKMsg(e.target.value)} placeholder="Write a quick shout-out..." className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white text-xs">Send Kudos</button>
            </form>
          )}
          {kudos.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">No kudos posted yet. Celebrate a teammate&apos;s win!</div>
          ) : kudos.map((k) => (
            <div key={k.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-start justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-[#0F294A] dark:text-sky-400">{k.toEmployeeName}</span>
                  <span className="rounded bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-medium">{k.badge}</span>
                </div>
                <p className="text-slate-700 dark:text-slate-300">{k.message}</p>
                <div className="text-[11px] text-slate-400">From {k.fromName} • {formatDateIndia(k.createdAt)}</div>
              </div>
              <button type="button" onClick={() => handleToggleLike(k)} className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs ${k.likedByUids.includes(currentUser.uid) ? 'border-rose-300 bg-rose-50 text-rose-600' : 'border-slate-200 text-slate-500'}`}>
                <Heart className="h-3.5 w-3.5" /> {k.likedByUids.length}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
