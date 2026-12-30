import { Link, useNavigate } from 'react-router-dom'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { TextField } from '@/components/ui/TextField'
import { LoginHero } from '../components/LoginHero'
import { ForgotPasswordDialog } from '../components/ForgotPasswordDialog'
import { LoginInfoDialog, type LoginInfo } from '../components/LoginInfoDialog'
import { useWorkspaceLogin } from '../hooks/useWorkspaceLogin'
import '../styles/login.css'
const year = new Date().getFullYear()
export function LoginPage() {
  const login = useWorkspaceLogin(), navigate = useNavigate()
  const [visible, setVisible] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [info, setInfo] = useState<LoginInfo | null>(null)
  const failure = useRef<HTMLDivElement>(null)
  const success = useRef<HTMLDivElement>(null)
  const loading = login.status === 'loading'
  useEffect(() => {
    document.title = 'Sign in | Zippy Admin + CRM'
  }, [])
  useEffect(() => {
    if (login.status === 'error') failure.current?.focus()
    if (login.status === 'success') {
      setVisible(false)
      success.current?.focus()
      navigate(login.destination, { replace: true })
    }
  }, [login.status, login.destination, navigate])
  function submit(event: FormEvent) {
    event.preventDefault()
    const field = login.submit()
    if (field)
      requestAnimationFrame(() =>
        document.getElementById(`login-${field}`)?.focus(),
      )
  }
  return (
    <div className="login-layout">
      <LoginHero />
      <section className="login-panel" aria-labelledby="login-title">
        <div className="login-topbar">
          <span className="login-workspace-label">
            YOUR TEAM. ONE WORKSPACE.
          </span>
          <button type="button" onClick={() => setInfo('help')}>
            <Icon name="help" size={17} />
            <span>Need a hand?</span>
          </button>
        </div>
        <div className="login-main">
          <div className="login-heading">
            <p className="login-eyebrow">
              <span />
              WELCOME TO YOUR WORKSPACE
            </p>
            <h1 id="login-title">
              {login.status === 'success' ? 'You’re all set.' : 'Welcome back.'}
            </h1>
            <p>
              {login.status === 'success'
                ? 'Your workspace is ready.'
                : 'Good to see you. Let’s make today run beautifully.'}
            </p>
          </div>
          {login.status === 'success' ? (
            <div
              className="login-success"
              ref={success}
              tabIndex={-1}
              role="status"
            >
              <span className="auth-result-icon">
                <Icon name="check" size={30} />
              </span>
              <h2>Signed in securely.</h2>
              <p>
                Your session is active and your workspace is ready.
              </p>
              <Link to={login.destination} className="auth-submit">
                Open workspace
              </Link>
              <Button
                variant="secondary"
                className="login-return-button"
                onClick={() => {
                  login.reset()
                  requestAnimationFrame(() =>
                    document.getElementById('login-identity')?.focus(),
                  )
                }}
              >
                Back to sign in
              </Button>
            </div>
          ) : (
            <>
              <form
                className="login-form"
                onSubmit={submit}
                noValidate
                aria-busy={loading}
              >
                {login.status === 'error' && (
                  <div
                    className="login-form-alert"
                    ref={failure}
                    role="alert"
                    tabIndex={-1}
                  >
                    <Icon name="info" size={19} />
                    <div>
                      <strong>Let’s try that once more.</strong>
                      <p>
                        {login.failureMessage}
                      </p>
                    </div>
                  </div>
                )}
                <TextField
                  id="login-identity"
                  label="Work email"
                  value={login.values.identity}
                  error={login.errors.identity}
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={254}
                  required
                  placeholder="name@company.com"
                  disabled={loading}
                  leading={<Icon name="user" size={19} />}
                  onBlur={() => login.blur('identity')}
                  onChange={(event) =>
                    login.change('identity', event.target.value)
                  }
                />
                <TextField
                  id="login-password"
                  label="Password"
                  type={visible ? 'text' : 'password'}
                  value={login.values.password}
                  error={login.errors.password}
                  autoComplete="current-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={254}
                  required
                  placeholder="Enter your password"
                  disabled={loading}
                  leading={<Icon name="lock" size={19} />}
                  onBlur={() => login.blur('password')}
                  onChange={(event) =>
                    login.change('password', event.target.value)
                  }
                  trailing={
                    <button
                      type="button"
                      className="ui-icon-button"
                      aria-label={visible ? 'Hide password' : 'Show password'}
                      aria-pressed={visible}
                      disabled={loading}
                      onClick={() => setVisible((value) => !value)}
                    >
                      <Icon name={visible ? 'eyeOff' : 'eye'} size={19} />
                    </button>
                  }
                />
                <div className="login-form-options">
                  <label className="login-remember">
                    <input
                      type="checkbox"
                      checked={login.remember}
                      disabled={loading}
                      onChange={(event) =>
                        login.setRemember(event.target.checked)
                      }
                    />
                    <span>Remember me</span>
                  </label>
                  <button
                    type="button"
                    className="login-forgot"
                    disabled={loading}
                    onClick={() => setForgot(true)}
                  >
                    Forgot password?
                  </button>
                </div>
                <Button
                  type="submit"
                  className="auth-submit login-submit"
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <span className="auth-spinner" />
                      <span role="status">Signing you in…</span>
                    </>
                  ) : (
                    <>
                      <Icon name="lock" size={18} />
                      Sign in to workspace
                    </>
                  )}
                </Button>
                <p className="login-remember-note">
                  Remember me saves your sign-in ID, never your password.
                </p>
              </form>
              <p className="login-access">
                Need workspace access?{' '}
                <button type="button" onClick={() => setInfo('help')}>
                  Let’s get you started
                </button>
              </p>
            </>
          )}
          <div className="login-mode">
            <Icon name="shield" size={15} />
            <span>Admin + CRM · Secure sign-in</span>
          </div>
        </div>
        <footer className="login-footer">
          <span>© {year} Zippy Laundry</span>
          <div>
            <button type="button" onClick={() => setInfo('privacy')}>
              Privacy
            </button>
            <span aria-hidden="true">·</span>
            <button type="button" onClick={() => setInfo('terms')}>
              Terms
            </button>
          </div>
        </footer>
      </section>
      {forgot && (
        <ForgotPasswordDialog
          initialIdentity={login.values.identity}
          workspace={login.workspace}
          onClose={() => setForgot(false)}
        />
      )}
      {info && (
        <LoginInfoDialog
          kind={info}
          onClose={() => setInfo(null)}
        />
      )}
    </div>
  )
}
