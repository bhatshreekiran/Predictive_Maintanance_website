import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Activity, Lock, AlertCircle } from 'lucide-react';
import { useAuth } from './AuthProvider';
import { APP_CONFIG } from '../config/appConfig';

/**
 * Operator sign-in screen. Sign-ups are disabled; accounts are provisioned in Supabase.
 */
export function Login() {
  const { user, loading, isMockAuth, signIn } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState(isMockAuth ? 'operator@cogxar.local' : '');
  const [password, setPassword] = useState(isMockAuth ? 'demo-access' : '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!loading && user) {
    const dest = (location.state as { from?: string } | null)?.from || '/';
    return <Navigate to={dest} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const result = await signIn(email, password);
    setSubmitting(false);
    if (result.error) {
      setError(result.error);
    }
  };

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px 16px',
      }}
    >
      <section
        className="card"
        style={{ width: '100%', maxWidth: '400px', padding: '28px' }}
        aria-labelledby="login-title"
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
          <Activity size={22} color="var(--accent)" aria-hidden="true" />
          <h1 id="login-title" style={{ margin: 0, fontSize: '1.375rem', fontWeight: 700 }}>
            {APP_CONFIG.APP_NAME}
          </h1>
        </div>
        <p style={{ margin: '0 0 24px', color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
          Industrial motor vibration monitoring
        </p>

        {isMockAuth && (
          <div
            className="panel"
            style={{
              padding: '10px 12px',
              marginBottom: '18px',
              fontSize: '0.8125rem',
              color: 'var(--accent)',
            }}
          >
            Mock data mode is active (<code>VITE_USE_MOCK=true</code>). Use the prefilled
            credentials or any email/password to sign in.
          </div>
        )}

        {error && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              padding: '10px 12px',
              marginBottom: '16px',
              borderRadius: '8px',
              border: '1px solid var(--red)',
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              color: 'var(--text-primary)',
              fontSize: '0.8125rem',
            }}
          >
            <AlertCircle size={16} color="var(--red)" style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <label
              htmlFor="login-email"
              style={{
                display: 'block',
                fontSize: '0.8125rem',
                fontWeight: 500,
                color: 'var(--text-secondary)',
                marginBottom: '6px',
              }}
            >
              Email
            </label>
            <input
              id="login-email"
              className="input"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="operator@company.com"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              style={{
                display: 'block',
                fontSize: '0.8125rem',
                fontWeight: 500,
                color: 'var(--text-secondary)',
                marginBottom: '6px',
              }}
            >
              Password
            </label>
            <input
              id="login-password"
              className="input"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting}
            style={{ marginTop: '6px', width: '100%', padding: '10px 16px' }}
          >
            <Lock size={15} aria-hidden="true" />
            <span>{submitting ? 'Signing in…' : 'Sign in'}</span>
          </button>
        </form>

        <p
          style={{
            margin: '18px 0 0',
            fontSize: '0.75rem',
            color: 'var(--text-muted)',
            textAlign: 'center',
          }}
        >
          Read-only monitoring access. Contact your administrator for an account.
        </p>
      </section>
    </main>
  );
}
