import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, ShieldAlert, X } from 'lucide-react';
import { apiRequest } from './lib/api';
import { logOutFirebase } from './lib/firebase';
import { AppShell, type AppRoute } from './components/AppShell';
import { LoginView } from './components/LoginView';
import { AmbientBackground } from './components/AmbientBackground';
import { useAnimatedPresence } from './hooks/useAnimatedPresence';
import type { AuthUser, MasterReference, ModuleKey } from './shared/types';

const DashboardView = lazy(() =>
  import('./components/DashboardView').then((m) => ({ default: m.DashboardView })),
);
const DeepAnalyticsView = lazy(() =>
  import('./components/DeepAnalyticsView').then((m) => ({ default: m.DeepAnalyticsView })),
);
const MerchantsView = lazy(() =>
  import('./components/MerchantsView').then((m) => ({ default: m.MerchantsView })),
);
const RenewalsView = lazy(() =>
  import('./components/RenewalsView').then((m) => ({ default: m.RenewalsView })),
);
const QrisQueueView = lazy(() =>
  import('./components/QrisQueueView').then((m) => ({ default: m.QrisQueueView })),
);
const BackupView = lazy(() =>
  import('./components/BackupView').then((m) => ({ default: m.BackupView })),
);
const ReferencesView = lazy(() =>
  import('./components/ReferencesView').then((m) => ({ default: m.ReferencesView })),
);
const UsersRbacView = lazy(() =>
  import('./components/UsersRbacView').then((m) => ({ default: m.UsersRbacView })),
);
const AuditLogsView = lazy(() =>
  import('./components/AuditLogsView').then((m) => ({ default: m.AuditLogsView })),
);

const GlassRouteFallback: React.FC = () => (
  <div className="space-y-4" aria-busy="true" aria-label="Loading page">
    <div className="glass-panel rounded-2xl p-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {Array.from({ length: 7 }).map((_, i) => (
          <div key={i} className="h-10 rounded-xl glass-shimmer" />
        ))}
      </div>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="glass-panel rounded-2xl p-5 space-y-2.5">
          <div className="h-3.5 w-24 rounded-md glass-shimmer" />
          <div className="h-8 w-36 rounded-lg glass-shimmer" />
          <div className="h-3 w-32 rounded-md glass-shimmer" />
        </div>
      ))}
    </div>
    <div className="glass-panel rounded-[24px] p-5">
      <div className="h-64 rounded-xl glass-shimmer" />
    </div>
  </div>
);

const VALID_ROUTES: AppRoute[] = [
  '/dashboard',
  '/analytics',
  '/merchants',
  '/renewals',
  '/qris',
  '/backup',
  '/settings/references',
  '/settings/users',
  '/settings/audit-logs',
];

const ROUTE_MODULE_MAP: Record<AppRoute, ModuleKey> = {
  '/dashboard': 'dashboard',
  '/analytics': 'deep_analytics',
  '/merchants': 'merchants',
  '/renewals': 'billing',
  '/qris': 'qris_mid',
  '/backup': 'backup',
  '/settings/references': 'references',
  '/settings/users': 'users',
  '/settings/audit-logs': 'audit_logs',
};

function readInitialRoute(): AppRoute {
  const path = window.location.pathname as AppRoute;
  if (VALID_ROUTES.includes(path)) return path;
  return '/dashboard';
}

interface ToastState {
  message: string;
  tone: 'success' | 'error';
}

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [requiresBootstrap, setRequiresBootstrap] = useState(false);
  const [defaultAdminEmail, setDefaultAdminEmail] = useState('andaru@lunapos.id');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [references, setReferences] = useState<MasterReference[]>([]);
  const [currentPath, setCurrentPath] = useState<AppRoute>(readInitialRoute);
  const [displayedPath, setDisplayedPath] = useState<AppRoute>(readInitialRoute);
  const displayedPathRef = useRef<AppRoute>(displayedPath);
  const [routePhase, setRoutePhase] = useState<'idle' | 'exiting'>('idle');
  const [routeDir, setRouteDir] = useState<'down' | 'up'>('down');
  const routeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  displayedPathRef.current = displayedPath;
  const [toast, setToast] = useState<ToastState | null>(null);
  const [renderedToast, setRenderedToast] = useState<ToastState | null>(null);
  const toastPresence = useAnimatedPresence(Boolean(toast), 220);

  const notify = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    const next: ToastState = { message, tone };
    setRenderedToast(next);
    setToast(next);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const loadReferences = useCallback(async () => {
    try {
      const res = await apiRequest<{ references: MasterReference[] }>('/api/references');
      setReferences(res.references);
    } catch {
      // Ignore before auth
    }
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const res = await apiRequest<{ user: AuthUser }>('/api/auth/me');
      setUser(res.user);
      await loadReferences();
    } catch {
      setUser(null);
    }
  }, [loadReferences]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const setupStatus = await apiRequest<{
          requiresBootstrap: boolean;
          defaultAdminEmail: string;
          sessionUser: AuthUser | null;
        }>('/api/auth/setup-status');
        if (!active) return;
        setRequiresBootstrap(setupStatus.requiresBootstrap);
        setDefaultAdminEmail(setupStatus.defaultAdminEmail);
        if (setupStatus.sessionUser) {
          setUser(setupStatus.sessionUser);
          await loadReferences();
        }
      } catch {
        // Ignore boot network errors; login screen remains usable
      } finally {
        if (active) setBootLoading(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [loadReferences]);

  const transitionToRoute = useCallback((nextPath: AppRoute) => {
    if (routeTimerRef.current) {
      clearTimeout(routeTimerRef.current);
      routeTimerRef.current = null;
    }
    setCurrentPath(nextPath);
    const prevDisplayed = displayedPathRef.current;
    if (prevDisplayed === nextPath) {
      setRoutePhase('idle');
      return;
    }
    const prevIdx = VALID_ROUTES.indexOf(prevDisplayed);
    const nextIdx = VALID_ROUTES.indexOf(nextPath);
    setRouteDir(nextIdx >= prevIdx ? 'down' : 'up');
    setRoutePhase('exiting');
    routeTimerRef.current = setTimeout(() => {
      displayedPathRef.current = nextPath;
      setDisplayedPath(nextPath);
      setRoutePhase('idle');
      routeTimerRef.current = null;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 125);
  }, []);

  useEffect(() => {
    return () => {
      if (routeTimerRef.current) clearTimeout(routeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onPopState = () => transitionToRoute(readInitialRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [transitionToRoute]);

  const navigate = useCallback(
    (path: AppRoute, search?: string) => {
      const nextUrl = search ? `${path}${search.startsWith('?') ? search : `?${search}`}` : path;
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (currentUrl !== nextUrl) {
        window.history.pushState({}, '', nextUrl);
      }
      transitionToRoute(path);
    },
    [transitionToRoute],
  );

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore
    }
    try {
      await logOutFirebase();
    } catch {
      // Ignore
    }
    setUser(null);
    setReferences([]);
    navigate('/dashboard');
  };

  if (bootLoading) {
    return (
      <>
        <AmbientBackground />
        <div className="luna-canvas min-h-screen flex items-center justify-center p-6">
          <div className="glass-panel rounded-[24px] px-8 py-7 flex items-center gap-4 anim-modal-in">
            <img
              src="/assets/aistudio/logo_luna_4fbff2a3.png?v=2"
              alt="LUNAHD logo"
              className="w-10 h-10 object-contain drop-shadow-[0_6px_14px_rgba(88,28,135,0.25)] animate-pulse shrink-0"
            />
            <div>
              <div className="text-sm font-bold text-[#4C1D95]">Loading LUNAHD...</div>
              <div className="text-xs text-[#4C476B]">Preparing workspace</div>
            </div>
          </div>
        </div>
      </>
    );
  }

  if (!user) {
    return (
      <>
        <AmbientBackground />
        <LoginView
          requiresBootstrap={requiresBootstrap}
          defaultAdminEmail={defaultAdminEmail}
          onAuthenticated={async (authedUser) => {
            setUser(authedUser);
            setRequiresBootstrap(false);
            await loadReferences();
            const firstAccessible =
              VALID_ROUTES.find((r) => authedUser.permissions[ROUTE_MODULE_MAP[r]]?.canView) ??
              '/dashboard';
            navigate(firstAccessible);
          }}
        />
      </>
    );
  }

  const requiredModule = ROUTE_MODULE_MAP[displayedPath];
  const canViewCurrent = Boolean(user.permissions[requiredModule]?.canView);
  const routeAnimClass =
    routePhase === 'exiting'
      ? 'anim-page-exit'
      : routeDir === 'up'
        ? 'anim-page-enter-up'
        : 'anim-page-enter';

  return (
    <>
      <AmbientBackground />
      <AppShell
        user={user}
        currentPath={currentPath}
        onNavigate={navigate}
        onLogout={() => void handleLogout()}
      >
        <div key={displayedPath} className={routeAnimClass}>
          {!canViewCurrent ? (
            <div className="glass-panel rounded-[24px] p-12 text-center max-w-lg mx-auto mt-10">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-rose-500/18 to-rose-400/10 border border-white/45 text-rose-600 flex items-center justify-center mx-auto mb-4">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-bold text-[#1E1B4B]">Access Restricted (403)</h2>
              <p className="text-sm text-[#4C476B] mt-2">
                Your role ({user.role}) does not have permission to view this module. Contact an administrator to update the RBAC matrix.
              </p>
            </div>
          ) : (
            <Suspense fallback={<GlassRouteFallback />}>
              {displayedPath === '/dashboard' && <DashboardView references={references} />}
              {displayedPath === '/analytics' && (
                <DeepAnalyticsView
                  references={references}
                  onNavigateToSuspended={() => navigate('/merchants', '?posStatus=Suspend')}
                  onNavigateToMerchant={(merchantId) =>
                    navigate('/merchants', `?merchantId=${encodeURIComponent(merchantId)}`)
                  }
                />
              )}
              {displayedPath === '/merchants' && (
                <MerchantsView
                  user={user}
                  references={references}
                  onNotify={notify}
                />
              )}
              {displayedPath === '/renewals' && (
                <RenewalsView user={user} references={references} onNotify={notify} />
              )}
              {displayedPath === '/qris' && (
                <QrisQueueView user={user} references={references} onNotify={notify} />
              )}
              {displayedPath === '/backup' && <BackupView user={user} onNotify={notify} />}
              {displayedPath === '/settings/references' && (
                <ReferencesView
                  user={user}
                  onReferencesChanged={() => void loadReferences()}
                  onNotify={notify}
                />
              )}
              {displayedPath === '/settings/users' && (
                <UsersRbacView
                  currentUser={user}
                  onUserProfileChanged={() => void refreshMe()}
                  onNavigate={navigate}
                  onNotify={notify}
                />
              )}
              {displayedPath === '/settings/audit-logs' && (
                <AuditLogsView
                  user={user}
                  onNotify={notify}
                />
              )}
            </Suspense>
          )}
        </div>
      </AppShell>

      {/* Toast notification */}
      {toastPresence.mounted && renderedToast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-[60] max-w-sm glass-panel-solid rounded-2xl px-4 py-3 flex items-center gap-3 shadow-lg border ${
            renderedToast.tone === 'error'
              ? 'border-rose-200 text-rose-700'
              : 'border-emerald-200 text-emerald-800'
          } ${toastPresence.closing ? 'anim-toast-out' : 'anim-toast-in'}`}
        >
          {renderedToast.tone === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span className="text-xs font-semibold flex-1">{renderedToast.message}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
            className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
