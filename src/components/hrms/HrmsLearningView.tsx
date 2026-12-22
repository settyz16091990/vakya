import React, { useMemo, useState } from 'react';
import { doc, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ExternalLink,
  GraduationCap,
  Plus,
  Upload,
} from 'lucide-react';
import { db, storage } from '../../lib/firebase';
import { getExpiringCertificates } from '../../lib/hrmsPhase3cEngine';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsCourseAssignmentRecord,
  type HrmsCourseFormat,
  type HrmsCourseRecord,
  type HrmsEmployeeRecord,
  type HrmsEmployeeSkillRecord,
} from '../../types/hrms';
import type { AuthClaims, CompanyRecord, CompanyUserRecord, DepartmentRecord } from '../../types/vakya';

interface HrmsLearningViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  employees: HrmsEmployeeRecord[];
  departments: DepartmentRecord[];
  courses: HrmsCourseRecord[];
  assignments: HrmsCourseAssignmentRecord[];
  skills: HrmsEmployeeSkillRecord[];
}

type LmsSubTab = 'courses' | 'assignments' | 'skills';

const uidGen = (p: string) => `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export const HrmsLearningView: React.FC<HrmsLearningViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  employees,
  departments,
  courses,
  assignments,
  skills,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const isMgr = isAdmin || hasPermission(claims, 'hrms.learning.manage');
  const myEmp = useMemo(() => employees.find((e) => e.linkedUid === currentUser.uid) || null, [employees, currentUser.uid]);

  const [subTab, setSubTab] = useState<LmsSubTab>('courses');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Course form
  const [showCourseForm, setShowCourseForm] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Compliance');
  const [format, setFormat] = useState<HrmsCourseFormat>('link');
  const [desc, setDesc] = useState('');
  const [url, setUrl] = useState('');
  const [duration, setDuration] = useState('30');
  const [mandatory, setMandatory] = useState(false);
  const [courseFile, setCourseFile] = useState<File | null>(null);

  // Assign form
  const [assignCourseId, setAssignCourseId] = useState('');
  const [assignTargetType, setAssignTargetType] = useState<'employee' | 'department'>('employee');
  const [assignTargetId, setAssignTargetId] = useState('');
  const [assignDue, setAssignDue] = useState(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));

  // Skill form
  const [skillName, setSkillName] = useState('');
  const [skillLevel, setSkillLevel] = useState('3');

  const flash = (msg: string, isErr = false) => {
    if (isErr) { setError(msg); setNotice(''); } else { setNotice(msg); setError(''); }
    setTimeout(() => { setNotice(''); setError(''); }, 4500);
  };

  const expiringCerts = useMemo(
    () => getExpiringCertificates(assignments, new Date().toISOString().slice(0, 10), 30),
    [assignments]
  );

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMgr || readOnly || !title.trim()) return;
    const id = uidGen('crs');
    const now = new Date().toISOString();
    let fileName: string | undefined;
    let storagePath: string | undefined;
    if (format === 'document' && courseFile) {
      if (courseFile.size > 5 * 1024 * 1024) {
        flash('Course document must be 5 MB or smaller.', true);
        return;
      }
      const safe = courseFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      storagePath = paths.storageLearningFile(id, safe);
      fileName = courseFile.name;
      await uploadBytes(ref(storage, storagePath), courseFile);
    }
    try {
      await setDoc(doc(db, paths.courseDoc(id)), {
        id,
        companyId,
        title: title.trim(),
        category,
        format,
        description: desc.trim(),
        url: format !== 'document' ? url.trim() || undefined : undefined,
        fileName,
        storagePath,
        durationMinutes: Number(duration) || 30,
        mandatory,
        createdByName: currentUser.name,
        createdAt: now,
        updatedAt: now,
      } satisfies HrmsCourseRecord);
      setTitle(''); setDesc(''); setUrl(''); setCourseFile(null); setShowCourseForm(false);
      flash('Course created.');
    } catch {
      flash('Could not create course.', true);
    }
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMgr || readOnly || !assignCourseId || !assignTargetId) return;
    const course = courses.find((c) => c.id === assignCourseId);
    if (!course) return;
    const targets = assignTargetType === 'department'
      ? employees.filter((x) => x.departmentId === assignTargetId && x.status !== 'Exited')
      : employees.filter((x) => x.id === assignTargetId);
    if (!targets.length) {
      flash('No matching employees found.', true);
      return;
    }
    const batch = writeBatch(db);
    const now = new Date().toISOString();
    for (const emp of targets) {
      const id = `ca_${course.id}_${emp.id}`.slice(0, 120);
      batch.set(doc(db, paths.courseAssignmentDoc(id)), {
        id,
        companyId,
        courseId: course.id,
        courseTitle: course.title,
        employeeId: emp.id,
        employeeName: emp.fullName,
        departmentId: emp.departmentId,
        linkedUid: emp.linkedUid,
        reportingManagerUid: emp.reportingManagerUid,
        ownerId: emp.linkedUid || emp.ownerId,
        dueDate: assignDue,
        status: 'assigned',
        createdAt: now,
        updatedAt: now,
      } satisfies HrmsCourseAssignmentRecord, { merge: true });
    }
    try {
      await batch.commit();
      flash(`Assigned "${course.title}" to ${targets.length} employee${targets.length === 1 ? '' : 's'}.`);
    } catch {
      flash('Could not assign course.', true);
    }
  };

  const handleComplete = async (a: HrmsCourseAssignmentRecord, certFile?: File, expiryDate?: string) => {
    if (readOnly) return;
    const now = new Date().toISOString();
    let certificateName = a.certificateName;
    let certificateStoragePath = a.certificateStoragePath;
    if (certFile) {
      if (certFile.size > 5 * 1024 * 1024) {
        flash('Certificate must be 5 MB or smaller.', true);
        return;
      }
      const safe = certFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      certificateStoragePath = paths.storageCertificateFile(a.id, safe);
      certificateName = certFile.name;
      await uploadBytes(ref(storage, certificateStoragePath), certFile, {
        customMetadata: { ownerId: a.ownerId, reportingManagerUid: a.reportingManagerUid || '' },
      });
    }
    try {
      await updateDoc(doc(db, paths.courseAssignmentDoc(a.id)), {
        status: 'completed',
        completedAt: now,
        certificateName: certificateName || '',
        certificateStoragePath: certificateStoragePath || '',
        certificateExpiryDate: expiryDate || a.certificateExpiryDate || '',
        updatedAt: now,
      });
      flash(`Marked "${a.courseTitle}" completed.`);
    } catch {
      flash('Could not update completion.', true);
    }
  };

  const handleAddSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !skillName.trim()) return;
    const id = uidGen('skl');
    try {
      await setDoc(doc(db, paths.employeeSkillDoc(id)), {
        id,
        companyId,
        employeeId: myEmp?.id || currentUser.uid,
        employeeName: myEmp?.fullName || currentUser.name,
        departmentId: myEmp?.departmentId || 'general',
        linkedUid: currentUser.uid,
        reportingManagerUid: myEmp?.reportingManagerUid,
        ownerId: currentUser.uid,
        skillName: skillName.trim(),
        proficiency: Number(skillLevel) as 1 | 2 | 3 | 4 | 5,
        updatedAt: new Date().toISOString(),
      } satisfies HrmsEmployeeSkillRecord);
      setSkillName('');
      flash('Skill saved.');
    } catch {
      flash('Could not save skill.', true);
    }
  };

  const openFile = async (path: string) => {
    try {
      const link = await getDownloadURL(ref(storage, path));
      const a = document.createElement('a'); a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.click();
    } catch {
      flash('You do not have permission to open this file.', true);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Learning &amp; Skills</h2>
          <p className="text-xs text-slate-500">Training courses, assignments, completion tracking, certificates with expiry alerts, and skills matrix.</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {([
            { id: 'courses', label: `Courses (${courses.length})`, icon: GraduationCap },
            { id: 'assignments', label: `Assignments (${assignments.length})`, icon: CheckCircle2 },
            { id: 'skills', label: 'Skills Matrix', icon: Award },
          ] as const).map((st) => {
            const Icon = st.icon;
            return (
              <button key={st.id} type="button" onClick={() => setSubTab(st.id)} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${subTab === st.id ? 'bg-[#0F294A] text-white dark:bg-sky-600' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>
                <Icon className="h-3.5 w-3.5" /> {st.label}
              </button>
            );
          })}
        </div>
      </div>

      {expiringCerts.length > 0 && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {expiringCerts.length} certificate{expiringCerts.length === 1 ? '' : 's'} expiring within 30 days (or already expired).
        </div>
      )}

      {notice && <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">{notice}</div>}
      {error && <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">{error}</div>}

      {/* COURSES */}
      {subTab === 'courses' && (
        <div className="space-y-3">
          {isMgr && !readOnly && (
            <div className="flex justify-end">
              <button type="button" onClick={() => setShowCourseForm((v) => !v)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3 py-1.5 text-xs text-white">
                <Plus className="h-3.5 w-3.5" /> Add Course
              </button>
            </div>
          )}
          {showCourseForm && (
            <form onSubmit={handleCreateCourse} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
              <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Course title" className="md:col-span-2 rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <select value={format} onChange={(e) => setFormat(e.target.value as HrmsCourseFormat)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                <option value="link">Web Link</option><option value="video">Video URL</option><option value="document">Document Upload</option>
              </select>
              <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category (e.g., POSH, Safety)" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <input type="number" value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="Minutes" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              {format === 'document' ? (
                <label className="inline-flex items-center gap-2 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 text-xs cursor-pointer">
                  <Upload className="h-3.5 w-3.5" /><span className="truncate">{courseFile ? courseFile.name : 'Upload PDF/Slide'}</span>
                  <input type="file" className="hidden" onChange={(e) => setCourseFile(e.target.files?.[0] || null)} />
                </label>
              ) : (
                <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              )}
              <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={2} placeholder="Course description" className="md:col-span-3 rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <div className="md:col-span-3 flex items-center justify-between">
                <label className="text-xs inline-flex items-center gap-2"><input type="checkbox" checked={mandatory} onChange={(e) => setMandatory(e.target.checked)} /> Mandatory training</label>
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white text-xs">Save Course</button>
              </div>
            </form>
          )}
          {courses.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">No training courses added yet.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {courses.map((c) => (
                <div key={c.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs space-y-2">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">{c.category} • {c.format} • {c.durationMinutes} min{c.mandatory ? ' • Mandatory' : ''}</div>
                  <h3 className="text-sm font-semibold">{c.title}</h3>
                  <p className="text-slate-600 dark:text-slate-300">{c.description}</p>
                  <div className="pt-1">
                    {c.url && <a href={c.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#0F294A] dark:text-sky-400 hover:underline"><ExternalLink className="h-3 w-3" /> Open Resource</a>}
                    {c.storagePath && <button type="button" onClick={() => openFile(c.storagePath!)} className="inline-flex items-center gap-1 text-[#0F294A] dark:text-sky-400 hover:underline"><ExternalLink className="h-3 w-3" /> {c.fileName || 'Open Document'}</button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ASSIGNMENTS */}
      {subTab === 'assignments' && (
        <div className="space-y-3">
          {isMgr && !readOnly && courses.length > 0 && (
            <form onSubmit={handleAssign} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 md:grid-cols-5 gap-2">
              <select required value={assignCourseId} onChange={(e) => setAssignCourseId(e.target.value)} className="rounded-lg border border-slate-300 bg-transparent px-2 py-1.5 text-xs">
                <option value="">Course...</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
              <select value={assignTargetType} onChange={(e) => { setAssignTargetType(e.target.value as 'employee' | 'department'); setAssignTargetId(''); }} className="rounded-lg border border-slate-300 bg-transparent px-2 py-1.5 text-xs">
                <option value="employee">Employee</option><option value="department">Department</option>
              </select>
              <select required value={assignTargetId} onChange={(e) => setAssignTargetId(e.target.value)} className="rounded-lg border border-slate-300 bg-transparent px-2 py-1.5 text-xs">
                <option value="">Select target...</option>
                {assignTargetType === 'employee'
                  ? employees.filter((e) => e.status !== 'Exited').map((e) => <option key={e.id} value={e.id}>{e.fullName}</option>)
                  : departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <input type="date" value={assignDue} onChange={(e) => setAssignDue(e.target.value)} className="rounded-lg border border-slate-300 bg-transparent px-2 py-1.5 text-xs" />
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white text-xs">Assign</button>
            </form>
          )}
          <div className="space-y-2">
            {assignments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">No course assignments yet.</div>
            ) : assignments.map((a) => (
              <div key={a.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-semibold">{a.courseTitle} — {a.employeeName}</div>
                  <div className="text-[11px] text-slate-500">Due: {formatDateIndia(a.dueDate)} • Status: <strong className="capitalize">{a.status.replace('_', ' ')}</strong>{a.certificateExpiryDate ? ` • Cert expires: ${formatDateIndia(a.certificateExpiryDate)}` : ''}</div>
                </div>
                <div className="flex items-center gap-2">
                  {a.certificateStoragePath && (
                    <button type="button" onClick={() => openFile(a.certificateStoragePath!)} className="inline-flex items-center gap-1 text-[#0F294A] hover:underline"><ExternalLink className="h-3 w-3" /> Cert</button>
                  )}
                  {a.status !== 'completed' && !readOnly && (isMgr || a.ownerId === currentUser.uid || a.linkedUid === currentUser.uid) && (
                    <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white cursor-pointer">
                      Complete (+ Cert)
                      <input type="file" className="hidden" onChange={(e) => handleComplete(a, e.target.files?.[0], new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10))} />
                    </label>
                  )}
                  {a.status !== 'completed' && !readOnly && (isMgr || a.ownerId === currentUser.uid || a.linkedUid === currentUser.uid) && (
                    <button type="button" onClick={() => handleComplete(a)} className="px-2.5 py-1 rounded border border-slate-300">Mark Done</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SKILLS MATRIX */}
      {subTab === 'skills' && (
        <div className="space-y-3">
          {!readOnly && (
            <form onSubmit={handleAddSkill} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap gap-2">
              <input required value={skillName} onChange={(e) => setSkillName(e.target.value)} placeholder="Skill (e.g., React, Tally, Negotiation)" className="flex-1 rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <select value={skillLevel} onChange={(e) => setSkillLevel(e.target.value)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                <option value="1">1 — Beginner</option><option value="2">2 — Basic</option><option value="3">3 — Intermediate</option><option value="4">4 — Advanced</option><option value="5">5 — Expert</option>
              </select>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white text-xs">Add Skill</button>
            </form>
          )}
          {skills.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">No skills logged yet.</div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-slate-500 border-b border-slate-100 dark:border-slate-800"><th className="p-3">Employee</th><th className="p-3">Skill</th><th className="p-3">Proficiency</th></tr></thead>
                <tbody>
                  {skills.map((s) => (
                    <tr key={s.id} className="border-b border-slate-100 dark:border-slate-800/60">
                      <td className="p-3 font-medium">{s.employeeName}</td>
                      <td className="p-3">{s.skillName}</td>
                      <td className="p-3">{'★'.repeat(s.proficiency)}{'☆'.repeat(5 - s.proficiency)} ({s.proficiency}/5)</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
