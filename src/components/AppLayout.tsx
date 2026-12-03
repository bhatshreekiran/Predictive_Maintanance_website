import { Activity, BarChart3, FlaskConical, History, LayoutDashboard, LogOut } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { APP_CONFIG, SHOW_SCORE_LAB, USE_MOCK } from '../config/appConfig';
import { getMockController } from '../data';
import type { MockScenario } from '../data/types';
import { NotificationBell } from '../features/notifications/NotificationBell';
import { ToastHost } from '../features/notifications/ToastHost';
import { useSelectedMachine } from '../state/SelectedMachineContext';

const MOCK_SCENARIOS: { value: MockScenario; label: string }[] = [
  { value: 'normal', label: 'Mock: Normal' },
  { value: 'warning', label: 'Mock: Warning' },
  { value: 'alarm', label: 'Mock: Alarm' },
  { value: 'stopped', label: 'Mock: Stopped' },
  { value: 'offline', label: 'Mock: Offline' },
  { value: 'empty', label: 'Mock: Empty' },
  { value: 'error', label: 'Mock: Error' },
  { value: 'demo-alerts', label: 'Mock: Demo Alerts' },
  { value: 'all-null-tags', label: 'Mock: All Null Tags' },
];

/**
 * Shared authenticated application shell with header, navigation tabs,
 * conditional machine selector, and sign-out control.
 */
export function AppLayout() {
  const { user, signOut } = useAuth();
  const { machines, selectedMachineId, setSelectedMachineId, reloadMachines } =
    useSelectedMachine();
  const mockController = getMockController();
  const [scenario, setScenario] = useState<MockScenario>(
    () => mockController?.getScenario() ?? 'normal',
  );
  const [scenarioKey, setScenarioKey] = useState(0);

  const handleScenarioChange = (next: MockScenario) => {
    if (!mockController) return;
    mockController.setScenario(next);
    setScenario(next);
    setScenarioKey((k) => k + 1);
    void reloadMachines();
  };

  return (
    <>
      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand-group">
            <NavLink to="/" className="brand-logo">
              <Activity size={20} color="var(--accent)" aria-hidden="true" />
              <span>{APP_CONFIG.APP_NAME}</span>
            </NavLink>

            <nav className="nav-tabs" aria-label="Primary navigation">
              <NavLink
                to="/"
                end
                className={({ isActive }) => `nav-tab ${isActive ? 'active' : ''}`}
              >
                <LayoutDashboard size={16} aria-hidden="true" />
                <span>Dashboard</span>
              </NavLink>
              <NavLink
                to="/trends"
                className={({ isActive }) => `nav-tab ${isActive ? 'active' : ''}`}
              >
                <BarChart3 size={16} aria-hidden="true" />
                <span>Trends</span>
              </NavLink>
              <NavLink
                to="/history"
                className={({ isActive }) => `nav-tab ${isActive ? 'active' : ''}`}
              >
                <History size={16} aria-hidden="true" />
                <span>History</span>
              </NavLink>
              {SHOW_SCORE_LAB && (
                <NavLink
                  to="/scores"
                  className={({ isActive }) => `nav-tab ${isActive ? 'active' : ''}`}
                >
                  <FlaskConical size={16} aria-hidden="true" />
                  <span>Scores</span>
                </NavLink>
              )}
            </nav>
          </div>

          <div className="header-controls">
            {machines.length > 1 && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <span className="sr-only">Select machine</span>
                <select
                  aria-label="Select machine"
                  className="select"
                  value={selectedMachineId ?? ''}
                  onChange={(e) => setSelectedMachineId(e.target.value)}
                >
                  {machines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.id})
                    </option>
                  ))}
                </select>
              </label>
            )}

            {USE_MOCK && mockController && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span className="sr-only">Mock scenario</span>
                <select
                  aria-label="Mock scenario"
                  className="select"
                  style={{ minWidth: '130px', fontSize: '0.8125rem', padding: '6px 10px' }}
                  value={scenario}
                  onChange={(e) => handleScenarioChange(e.target.value as MockScenario)}
                >
                  {MOCK_SCENARIOS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <NotificationBell />

            {user && (
              <span
                style={{
                  fontSize: '0.8125rem',
                  color: 'var(--text-muted)',
                  maxWidth: '180px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={user.email}
              >
                {user.email}
              </span>
            )}

            <button
              type="button"
              className="btn"
              onClick={() => void signOut()}
              aria-label="Log out"
              style={{ padding: '7px 12px' }}
            >
              <LogOut size={15} aria-hidden="true" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="main-container" key={scenarioKey}>
        <Outlet />
      </main>
      <ToastHost />
    </>
  );
}
