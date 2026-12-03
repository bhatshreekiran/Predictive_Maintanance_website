import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { Login } from './auth/Login';
import { ProtectedRoute } from './auth/ProtectedRoute';
import { AppLayout } from './components/AppLayout';
import { SHOW_SCORE_LAB } from './config/appConfig';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { HistoryPage } from './features/history/HistoryPage';
import { NotificationProvider } from './features/notifications/NotificationProvider';
import { ScoresPage } from './features/scores/ScoresPage';
import { TrendsPage } from './features/trends/TrendsPage';
import { SelectedMachineProvider } from './state/SelectedMachineContext';

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<ProtectedRoute />}>
            <Route
              element={
                <SelectedMachineProvider>
                  <NotificationProvider>
                    <AppLayout />
                  </NotificationProvider>
                </SelectedMachineProvider>
              }
            >
              <Route path="/" element={<DashboardPage />} />
              <Route path="/trends" element={<TrendsPage />} />
              <Route path="/history" element={<HistoryPage />} />
              {SHOW_SCORE_LAB && <Route path="/scores" element={<ScoresPage />} />}
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
