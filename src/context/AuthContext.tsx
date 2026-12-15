import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  sendEmailVerification,
  sendPasswordResetEmail,
  type User,
} from 'firebase/auth';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { auth, db, clearAllClientDataAndCaches, testConnection } from '../lib/firebase';
import { normalizeEmail } from '../lib/indiaFormat';
import { getFriendlyAuthError } from '../lib/permissions';
import type { AuthClaims, CompanyRecord, CompanyUserRecord } from '../types/vakya';
import { BRAND } from '../config/brand';

export type SessionGateState =
  | 'loading'
  | 'unauthenticated'
  | 'email_unverified'
  | 'missing_claims'
  | 'pending_approval'
  | 'account_blocked'
  | 'super_admin'
  | 'company_workspace';

interface AuthContextValue {
  gate: SessionGateState;
  firebaseUser: User | null;
  claims: AuthClaims | null;
  company: CompanyRecord | null;
  companyUser: CompanyUserRecord | null;
  blockReason: string | null;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  refreshClaims: () => Promise<void>;
  resendVerification: () => Promise<{ ok: boolean; message: string }>;
  requestPasswordReset: (email: string) => Promise<{ ok: boolean; message: string }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const failedAttemptsMap = new Map<string, { count: number; lockedUntil: number }>();

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [gate, setGate] = useState<SessionGateState>('loading');
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [claims, setClaims] = useState<AuthClaims | null>(null);
  const [company, setCompany] = useState<CompanyRecord | null>(null);
  const [companyUser, setCompanyUser] = useState<CompanyUserRecord | null>(null);
  const [blockReason, setBlockReason] = useState<string | null>(null);

  useEffect(() => {
    void testConnection();
  }, []);

  const resetInMemoryTenantState = useCallback(() => {
    setClaims(null);
    setCompany(null);
    setCompanyUser(null);
    setBlockReason(null);
  }, []);

  const resolveUserSession = useCallback(
    async (user: User | null) => {
      if (!user) {
        resetInMemoryTenantState();
        setFirebaseUser(null);
        setGate('unauthenticated');
        return;
      }

      setFirebaseUser(user);

      if (!user.emailVerified) {
        resetInMemoryTenantState();
        setGate('email_unverified');
        return;
      }

      try {
        const tokenResult = await user.getIdTokenResult(true);
        const raw = tokenResult.claims as Record<string, unknown>;
        const parsedClaims: AuthClaims = {
          role: raw.role as AuthClaims['role'],
          status: raw.status as AuthClaims['status'],
          companyId: typeof raw.companyId === 'string' && raw.companyId ? raw.companyId : undefined,
          designationId: typeof raw.designationId === 'string' ? raw.designationId : undefined,
          departmentId: typeof raw.departmentId === 'string' ? raw.departmentId : undefined,
          teamId: typeof raw.teamId === 'string' ? raw.teamId : undefined,
          vendorId: typeof raw.vendorId === 'string' ? raw.vendorId : undefined,
          visibilityScope: (raw.visibilityScope as AuthClaims['visibilityScope']) || 'own',
          sensitivePermissions: Array.isArray(raw.sensitivePermissions)
            ? (raw.sensitivePermissions as string[])
            : [],
          permissions: Array.isArray(raw.permissions) ? (raw.permissions as string[]) : [],
          email_verified: Boolean(raw.email_verified),
        };

        setClaims(parsedClaims);

        // 1. Super Admin route: must have super_admin claim and NO companyId
        if (parsedClaims.role === 'super_admin' && parsedClaims.status === 'active' && !parsedClaims.companyId) {
          setCompany(null);
          setCompanyUser(null);
          setGate('super_admin');
          return;
        }

        // 2. Pending company registration approval
        if (parsedClaims.status === 'pending_approval') {
          setBlockReason(getFriendlyAuthError('pending_approval'));
          setGate('pending_approval');
          return;
        }

        // 3. Deactivated or suspended user account
        if (parsedClaims.status === 'deactivated' || parsedClaims.status === 'suspended') {
          setBlockReason(getFriendlyAuthError(parsedClaims.status));
          setGate('account_blocked');
          return;
        }

        // 4. Missing companyId or role claim -> NEVER fall back to a default company!
        if (!parsedClaims.companyId || !parsedClaims.role) {
          setBlockReason(getFriendlyAuthError('missing_claims'));
          setGate('missing_claims');
          return;
        }

        // 5. Verify company & user record under companies/{claims.companyId} ONLY
        const companySnap = await getDoc(doc(db, 'companies', parsedClaims.companyId));
        if (!companySnap.exists()) {
          setBlockReason(getFriendlyAuthError('missing_claims'));
          setGate('missing_claims');
          return;
        }

        const companyData = companySnap.data() as CompanyRecord;
        if (['suspended', 'cancelled', 'soft_deleted', 'rejected'].includes(companyData.status)) {
          setBlockReason(getFriendlyAuthError(companyData.status));
          setGate('account_blocked');
          return;
        }
        if (companyData.status === 'pending_approval') {
          setBlockReason(getFriendlyAuthError('pending_approval'));
          setGate('pending_approval');
          return;
        }

        const userSnap = await getDoc(doc(db, 'companies', parsedClaims.companyId, 'users', user.uid));
        if (!userSnap.exists()) {
          setBlockReason(getFriendlyAuthError('missing_claims'));
          setGate('missing_claims');
          return;
        }
        const member = userSnap.data() as CompanyUserRecord;
        if (member.status !== 'active') {
          setBlockReason(getFriendlyAuthError(member.status));
          setGate('account_blocked');
          return;
        }

        setCompany(companyData);
        setCompanyUser(member);
        setGate('company_workspace');
      } catch {
        setBlockReason(getFriendlyAuthError('missing_claims'));
        setGate('missing_claims');
      }
    },
    [resetInMemoryTenantState]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      void resolveUserSession(user);
    });
    return unsub;
  }, [resolveUserSession]);

  // Live listener on logged-in user's OWN company document ONLY (never any other company!)
  useEffect(() => {
    if (gate !== 'company_workspace' || !claims?.companyId) return;
    const companyRef = doc(db, 'companies', claims.companyId);
    const unsub = onSnapshot(
      companyRef,
      (snap) => {
        if (!snap.exists()) {
          setGate('account_blocked');
          setBlockReason(getFriendlyAuthError('company_suspended'));
          return;
        }
        const updated = snap.data() as CompanyRecord;
        if (['suspended', 'cancelled', 'soft_deleted'].includes(updated.status)) {
          setBlockReason(getFriendlyAuthError(updated.status));
          setGate('account_blocked');
          return;
        }
        setCompany(updated);
      },
      () => {
        // Permission revoked synchronously when company suspended or user deactivated
        setBlockReason(getFriendlyAuthError('company_suspended'));
        setGate('account_blocked');
      }
    );
    return unsub;
  }, [gate, claims?.companyId]);

  const signIn = async (email: string, password: string) => {
    const normalized = normalizeEmail(email);
    const now = Date.now();
    const record = failedAttemptsMap.get(normalized);
    if (record && record.lockedUntil > now) {
      return { ok: false, error: getFriendlyAuthError('rate_limited') };
    }

    await clearAllClientDataAndCaches(true);
    try {
      await signInWithEmailAndPassword(auth, normalized, password);
      failedAttemptsMap.delete(normalized);
      return { ok: true };
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || 'unknown';
      const nextCount = (record?.count || 0) + 1;
      const lockedUntil =
        nextCount >= BRAND.SECURITY.MAX_LOGIN_ATTEMPTS
          ? now + BRAND.SECURITY.LOCKOUT_MINUTES * 60 * 1000
          : 0;
      failedAttemptsMap.set(normalized, { count: nextCount, lockedUntil });
      return {
        ok: false,
        error: lockedUntil > 0 ? getFriendlyAuthError('rate_limited') : getFriendlyAuthError(code),
      };
    }
  };

  const logout = async () => {
    resetInMemoryTenantState();
    await signOut(auth);
    await clearAllClientDataAndCaches(true);
    setGate('unauthenticated');
  };

  const refreshClaims = async () => {
    if (auth.currentUser) {
      await auth.currentUser.reload();
      await resolveUserSession(auth.currentUser);
    }
  };

  const resendVerification = async () => {
    if (!auth.currentUser) {
      return { ok: false, message: 'Please sign in first to resend your verification email.' };
    }
    try {
      await sendEmailVerification(auth.currentUser);
      return { ok: true, message: 'A fresh verification email has been sent to your inbox.' };
    } catch (err: unknown) {
      return { ok: false, message: getFriendlyAuthError((err as { code?: string })?.code || '') };
    }
  };

  const requestPasswordReset = async (email: string) => {
    const normalized = normalizeEmail(email);
    try {
      await sendPasswordResetEmail(auth, normalized);
      return {
        ok: true,
        message: 'If an account matches that email, a secure password reset link has been sent.',
      };
    } catch (err: unknown) {
      return { ok: false, message: getFriendlyAuthError((err as { code?: string })?.code || '') };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        gate,
        firebaseUser,
        claims,
        company,
        companyUser,
        blockReason,
        signIn,
        logout,
        refreshClaims,
        resendVerification,
        requestPasswordReset,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
