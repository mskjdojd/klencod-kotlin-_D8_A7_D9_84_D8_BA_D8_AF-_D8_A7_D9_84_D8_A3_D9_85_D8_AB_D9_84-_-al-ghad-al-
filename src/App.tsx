/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthView } from './components/AuthView';
import { BrandMark } from './components/BrandMark';
import { OfflineIndicator } from './components/PWAControls';
import { ParentPortal } from './components/ParentPortal';
import { useTheme } from './hooks/useTheme';
import { apiRequest, setAuthToken } from './lib/api';
import type { StudentProfile, UserAccount } from './types';

export default function App() {
  const { isDark, toggleTheme } = useTheme();
  const [initializing, setInitializing] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [hasEnvPasscode, setHasEnvPasscode] = useState(false);
  const [activeStaffCount, setActiveStaffCount] = useState(0);
  const [maxStaffAccounts, setMaxStaffAccounts] = useState(2);
  const [staffLimitReached, setStaffLimitReached] = useState(false);
  const [user, setUser] = useState<UserAccount | null>(null);
  const [student, setStudent] = useState<StudentProfile | null>(null);

  const bootstrapCheck = useCallback(async () => {
    try {
      const status = await apiRequest<{
        needsSetup: boolean;
        hasEnvPasscode: boolean;
        activeStaffCount?: number;
        maxStaffAccounts?: number;
        staffLimitReached?: boolean;
      }>('/api/auth/bootstrap-status');
      setNeedsSetup(status.needsSetup);
      setHasEnvPasscode(status.hasEnvPasscode);
      setActiveStaffCount(status.activeStaffCount ?? 0);
      setMaxStaffAccounts(status.maxStaffAccounts ?? 2);
      setStaffLimitReached(Boolean(status.staffLimitReached));

      if (!status.needsSetup) {
        try {
          const me = await apiRequest<{ user: UserAccount; student: StudentProfile | null }>(
            '/api/auth/me'
          );
          setUser(me.user);
          setStudent(me.student);
        } catch {
          setUser(null);
          setStudent(null);
        }
      }
    } finally {
      setInitializing(false);
    }
  }, []);

  useEffect(() => {
    bootstrapCheck();
  }, [bootstrapCheck]);

  const handleAuthenticated = (authUser: UserAccount, authStudent: StudentProfile | null) => {
    setNeedsSetup(false);
    setUser(authUser);
    setStudent(authStudent);
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setStudent(null);
    bootstrapCheck();
  };

  if (initializing) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center gap-4 p-6">
        <BrandMark size="lg" />
        <div className="text-center">
          <h1 className="text-xl font-bold text-navy-900 dark:text-white">الغد الأمثل</h1>
          <p className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            جاري تهيئة المنصة... معاً نحو مستقبل تعليمي أفضل
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      {!user ? (
        <AuthView
          needsSetup={needsSetup}
          hasEnvPasscode={hasEnvPasscode}
          activeStaffCount={activeStaffCount}
          maxStaffAccounts={maxStaffAccounts}
          staffLimitReached={staffLimitReached}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          onAuthenticated={handleAuthenticated}
        />
      ) : user.role === 'parent' ? (
        <ParentPortal
          user={user}
          initialStudent={student}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          onLogout={handleLogout}
        />
      ) : (
        <AdminDashboard
          user={user}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          onLogout={handleLogout}
        />
      )}
      <OfflineIndicator />
    </>
  );
}
