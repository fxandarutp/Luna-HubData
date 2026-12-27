import React, { useState } from 'react';
import {
  LayoutDashboard,
  BarChart3,
  Store,
  CalendarClock,
  QrCode,
  HardDriveDownload,
  SlidersHorizontal,
  Users,
  ScrollText,
  LogOut,
  Menu,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import type { AuthUser, ModuleKey } from '../shared/types';

export type AppRoute =
  | '/dashboard'
  | '/analytics'
  | '/merchants'
  | '/renewals'
  | '/qris'
  | '/backup'
  | '/settings/references'
  | '/settings/users'
  | '/settings/audit-logs';

interface NavItem {
  path: AppRoute;
  label: string;
  moduleKey: ModuleKey;
  icon: React.ComponentType<{ className?: string }>;
  group: 'Workspace' | 'Administration';
}

const NAV_ITEMS: NavItem[] = [
  { path: '/dashboard', label: 'Dashboard', moduleKey: 'dashboard', icon: LayoutDashboard, group: 'Workspace' },
  { path: '/analytics', label: 'Deep Analytics', moduleKey: 'deep_analytics', icon: BarChart3, group: 'Workspace' },
  { path: '/merchants', label: 'Master Data', moduleKey: 'merchants', icon: Store, group: 'Workspace' },
  { path: '/renewals', label: 'Renewals & Alerts', moduleKey: 'billing', icon: CalendarClock, group: 'Workspace' },
  { path: '/qris', label: 'QRIS & DGP', moduleKey: 'qris_mid', icon: QrCode, group: 'Workspace' },
  { path: '/backup', label: 'Backup & Export', moduleKey: 'backup', icon: HardDriveDownload, group: 'Workspace' },
  { path: '/settings/references', label: 'Master References', moduleKey: 'references', icon: SlidersHorizontal, group: 'Administration' },
  { path: '/settings/users', label: 'Users & RBAC', moduleKey: 'users', icon: Users, group: 'Administration' },
  { path: '/settings/audit-logs', label: 'Audit Logs', moduleKey: 'audit_logs', icon: ScrollText, group: 'Administration' },
];

interface AppShellProps {
  user: AuthUser;
  currentPath: AppRoute;
  onNavigate: (path: AppRoute) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

const SIDEBAR_STORAGE_KEY = 'lunahd:sidebar-open';

function readInitialSidebarOpen(): boolean {
  try {
    const stored = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (stored === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export const AppShell: React.FC<AppShellProps> = ({
  user,
  currentPath,
  onNavigate,
  onLogout,
  children,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(readInitialSidebarOpen);
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobilePresence = useAnimatedPresence(mobileOpen, 220);

  const toggleDesktopSidebar = () => {
    setSidebarOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors (e.g. private browsing restrictions)
      }
      return next;
    });
  };

  const visibleItems = NAV_ITEMS.filter((item) => user.permissions[item.moduleKey]?.canView);
  const workspaceItems = visibleItems.filter((i) => i.group === 'Workspace');
  const adminItems = visibleItems.filter((i) => i.group === 'Administration');

  const handleNavClick = (path: AppRoute) => {
    onNavigate(path);
    setMobileOpen(false);
  };

  const renderSidebarContent = (collapsed: boolean) => (
    <div className={`flex flex-col h-full ${collapsed ? 'px-3 py-5' : 'p-5'}`}>
      {/* Brand mark */}
      {collapsed ? (
        <div className="flex items-center justify-center mb-6">
          <button
            type="button"
            onClick={() => handleNavClick('/dashboard')}
            title="LUNAHD — Dashboard"
            aria-label="LUNAHD Dashboard"
            className="flex items-center justify-center cursor-pointer"
          >
            <img
              src="/assets/aistudio/logo_luna_4fbff2a3.png?v=2"
              alt="LUNAHD logo"
              className="w-9 h-9 object-contain drop-shadow-[0_6px_14px_rgba(88,28,135,0.28)] shrink-0"
            />
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 mb-8 px-1">
          <button
            type="button"
            onClick={() => handleNavClick('/dashboard')}
            className="flex items-center gap-3 text-left cursor-pointer min-w-0"
          >
            <img
              src="/assets/aistudio/logo_luna_4fbff2a3.png?v=2"
              alt="LUNAHD logo"
              className="w-10 h-10 object-contain drop-shadow-[0_6px_14px_rgba(88,28,135,0.28)] shrink-0"
            />
            <div className="min-w-0">
              <div className="text-base font-bold tracking-tight text-[#4C1D95] leading-none">
                LUNAHD
              </div>
              <div className="text-[11px] text-[#4C476B] mt-1 truncate">
                LUNAPOS HubData
              </div>
            </div>
          </button>
          {/* Mobile drawer close icon */}
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-[#4C476B] hover:bg-[#FAF8FF]/75 hover:text-[#4C1D95] shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Navigation groups */}
      <nav aria-label="Main navigation" className={`flex-1 overflow-y-auto ${collapsed ? 'space-y-4' : 'space-y-6 pr-0.5'}`}>
        {workspaceItems.length > 0 && (
          <div>
            {!collapsed && (
              <div className="px-3 mb-2 text-[11px] font-semibold text-[#4C476B]">
                Workspace
              </div>
            )}
            <div className="space-y-1.5">
              {workspaceItems.map((item) => {
                const Icon = item.icon;
                const active = currentPath === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    title={collapsed ? item.label : undefined}
                    aria-label={collapsed ? item.label : undefined}
                    onClick={() => handleNavClick(item.path)}
                    className={`relative flex items-center rounded-2xl text-sm font-medium whitespace-nowrap cursor-pointer transition-all duration-300 ${
                      collapsed
                        ? 'w-11 h-11 mx-auto justify-center'
                        : 'w-full gap-3 px-3.5 py-2.5'
                    } ${
                      active
                        ? 'glass-nav-active font-semibold text-white'
                        : `text-[#4C476B] hover:bg-[#FAF8FF]/75 hover:text-[#1E1B4B] ${collapsed ? '' : 'hover:translate-x-0.5'}`
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 transition-transform duration-200 ${active ? 'text-white scale-105' : ''}`} />
                    {!collapsed && <span>{item.label}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {adminItems.length > 0 && (
          <div className={collapsed ? 'pt-3 border-t border-purple-900/10' : ''}>
            {!collapsed && (
              <div className="px-3 mb-2 text-[11px] font-semibold text-[#4C476B]">
                Administration
              </div>
            )}
            <div className="space-y-1.5">
              {adminItems.map((item) => {
                const Icon = item.icon;
                const active = currentPath === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    title={collapsed ? item.label : undefined}
                    aria-label={collapsed ? item.label : undefined}
                    onClick={() => handleNavClick(item.path)}
                    className={`relative flex items-center rounded-2xl text-sm font-medium whitespace-nowrap cursor-pointer transition-all duration-300 ${
                      collapsed
                        ? 'w-11 h-11 mx-auto justify-center'
                        : 'w-full gap-3 px-3.5 py-2.5'
                    } ${
                      active
                        ? 'glass-nav-active font-semibold text-white'
                        : `text-[#4C476B] hover:bg-[#FAF8FF]/75 hover:text-[#1E1B4B] ${collapsed ? '' : 'hover:translate-x-0.5'}`
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 transition-transform duration-200 ${active ? 'text-white scale-105' : ''}`} />
                    {!collapsed && <span>{item.label}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </nav>

      {/* Current user footer */}
      <div className={`pt-4 mt-4 border-t border-purple-900/10 ${collapsed ? 'flex flex-col items-center gap-2.5' : ''}`}>
        {collapsed ? (
          <>
            <div
              title={`${user.name} · ${user.role.replace('_', ' ')}`}
              className="w-9 h-9 rounded-full bg-gradient-to-br from-purple-500/16 to-indigo-500/12 border border-white/45 text-[#4C1D95] font-semibold text-xs flex items-center justify-center shrink-0"
            >
              {user.name
                .split(' ')
                .map((p) => p[0])
                .slice(0, 2)
                .join('')
                .toUpperCase()}
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Sign Out"
              aria-label="Sign Out"
              className="w-10 h-10 flex items-center justify-center rounded-xl text-[#4C476B] bg-[#FAF8FF]/55 border border-purple-900/10 hover:text-rose-700 hover:bg-rose-50/80 hover:border-rose-200/70 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2.5 px-1.5 py-2 mb-2">
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-purple-500/16 to-indigo-500/12 border border-white/45 text-[#4C1D95] font-semibold text-xs flex items-center justify-center shrink-0">
                {user.name
                  .split(' ')
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join('')
                  .toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[#1E1B4B] leading-tight line-clamp-2">{user.name}</div>
                <div className="text-[11px] text-[#4C476B] truncate mt-0.5">
                  {user.role.replace('_', ' ')}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[#4C476B] bg-[#FAF8FF]/55 border border-purple-900/10 hover:text-rose-700 hover:bg-rose-50/80 hover:border-rose-200/70 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="luna-canvas min-h-screen flex">
      {/* Desktop floating detached glass sidebar (expanded or sleek icon rail) */}
      <aside
        id="desktop-sidebar"
        className={`hidden lg:block shrink-0 m-4 sticky top-4 z-30 h-[calc(100vh-2rem)] transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          sidebarOpen ? 'w-64' : 'w-[76px]'
        }`}
      >
        <div className="glass-sidebar rounded-[28px] w-full h-full overflow-hidden">
          {renderSidebarContent(!sidebarOpen)}
        </div>
        {/* Circular floating collapse/expand pill on the sidebar's right border edge */}
        <button
          type="button"
          data-testid="toggle-sidebar-desktop"
          aria-label={sidebarOpen ? 'Collapse menu bar' : 'Expand menu bar'}
          aria-controls="desktop-sidebar"
          aria-expanded={sidebarOpen}
          title={sidebarOpen ? 'Collapse menu bar' : 'Expand menu bar'}
          onClick={toggleDesktopSidebar}
          className="absolute -right-3.5 top-8 z-30 w-7 h-7 rounded-full flex items-center justify-center bg-white/80 hover:bg-white border border-purple-900/10 shadow-[0_4px_12px_rgba(76,29,149,0.12)] text-purple-900/60 hover:text-[#6D28D9] transition-all duration-200 cursor-pointer"
        >
          {sidebarOpen ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
        </button>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobilePresence.mounted && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className={`fixed inset-0 bg-[#1E1B4B]/25 backdrop-blur-sm ${
              mobilePresence.closing ? 'anim-backdrop-out' : 'anim-backdrop-in'
            }`}
            onClick={() => setMobileOpen(false)}
          />
          <aside
            className={`relative z-10 w-72 max-w-[85vw] m-3 h-[calc(100dvh-1.5rem)] rounded-[28px] glass-panel-solid overflow-hidden ${
              mobilePresence.closing ? 'anim-drawer-left-out' : 'anim-drawer-left-in'
            }`}
          >
            {renderSidebarContent(false)}
          </aside>
        </div>
      )}

      {/* Main content area — starts immediately with page content aligned to floating sidebar top */}
      <div className="flex-1 min-w-0 flex flex-col p-3 sm:p-4 lg:pl-0">
        <main className="flex-1 min-w-0 pb-20 lg:pb-6">{children}</main>
      </div>

      {/* Floating compact mobile menu button */}
      {!mobileOpen && (
        <button
          type="button"
          data-testid="toggle-sidebar-mobile"
          aria-label="Open navigation menu"
          onClick={() => setMobileOpen(true)}
          className="fixed bottom-5 left-5 z-40 lg:hidden w-12 h-12 rounded-2xl glass-panel-solid flex items-center justify-center text-[#4C1D95] border border-white/60 shadow-[0_10px_28px_rgba(76,29,149,0.22)] hover:text-[#6D28D9] cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>
      )}
    </div>
  );
};
