import { useEffect, useState } from 'react'
import {
  changeUserPin,
  ensureSeedUsers,
  getSession,
  loginWithPin,
  PASSWORD_RULE,
  resetUsersToDefaults,
  SEED_USERS,
  validatePassword,
  type AccessSession,
} from '../lib/accessControl'
import { appendAudit } from '../lib/audit'
import { beginSsoLogin, loadSsoConfig, pushAuditEntryOptional } from '../lib/auditSync'
import { stationName } from '../lib/relay'

type Props = {
  onLoggedIn: (session: AccessSession) => void
}

export function LoginGate({ onLoggedIn }: Props) {
  const [name, setName] = useState('admin')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [users, setUsers] = useState<string[]>([])
  const [pending, setPending] = useState<AccessSession | null>(null)
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [confirmReset, setConfirmReset] = useState(false)
  const [notice, setNotice] = useState('')
  const sso = loadSsoConfig()

  useEffect(() => {
    void ensureSeedUsers().then((list) => {
      setUsers(list.map((u) => u.name))
      setName(list[0]?.name ?? 'admin')
    })
    const existing = getSession()
    if (existing?.mustChangePin) {
      setPending(existing)
      setName(existing.name)
    }
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const session = await loginWithPin(name, pin)
    if (!session) {
      const entries = appendAudit({
        user: name.trim() || 'unknown',
        role: '',
        action: 'login_failed',
        detail: `failed password login · station ${stationName()}`,
        station: stationName(),
        meta: { hostname: stationName(), success: false },
      })
      pushAuditEntryOptional(entries[0]!)
      setError('Wrong user or password')
      return
    }
    if (session.mustChangePin) {
      setPending(session)
      setNewPin('')
      setConfirmPin('')
      return
    }
    onLoggedIn(session)
  }

  async function submitNewPin(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!pending) return
    if (newPin !== confirmPin) {
      setError('New passwords do not match')
      return
    }
    const invalid = validatePassword(newPin)
    if (invalid) {
      setError(invalid)
      return
    }
    try {
      await changeUserPin(pending.userId, newPin, { currentPin: pin })
      const next = getSession()
      if (!next || next.mustChangePin) {
        setError(
          'Password saved but session could not be restored — sign in again',
        )
        setPending(null)
        return
      }
      onLoggedIn(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save password')
    }
  }

  if (pending?.mustChangePin) {
    return (
      <div className="login-gate">
        <form className="login-card" onSubmit={(e) => void submitNewPin(e)}>
          <img
            className="login-logo"
            src="/assets/ramko-logo.png"
            alt="RAMKO"
          />
          <h1>Choose your password</h1>
          <p className="login-lead">
            Signed in as <strong>{pending.name}</strong>. The shared team
            password must be replaced before you can print or design. A word, a
            phrase or a number all work — {PASSWORD_RULE}.
          </p>
          <label className="field-stack">
            Current (team) password
            <input
              className="input input-lg"
              type="password"
              autoComplete="current-password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Current password"
            />
          </label>
          <label className="field-stack">
            New password
            <input
              className="input input-lg"
              type="password"
              autoComplete="new-password"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              placeholder={PASSWORD_RULE}
            />
          </label>
          <label className="field-stack">
            Confirm new password
            <input
              className="input input-lg"
              type="password"
              autoComplete="new-password"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value)}
              placeholder="Repeat the new password"
            />
          </label>
          {error && <p className="login-error">{error}</p>}
          <button type="submit" className="btn btn-primary print-go-btn">
            Save password & continue
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              setPending(null)
              setPin('')
              setError('')
            }}
          >
            Back
          </button>
        </form>
      </div>
    )
  }

  return (
    <div className="login-gate">
      <form className="login-card" onSubmit={(e) => void submit(e)}>
        <img
          className="login-logo"
          src="/assets/ramko-logo.png"
          alt="RAMKO"
        />
        <h1>Sign in</h1>
        <p className="login-lead">
          Enter your password to use Ramko Track on this station. Team
          passwords are listed for admins in <strong>STATUS.md</strong> —
          designers are asked to pick their own on first sign-in.
        </p>
        <label className="field-stack">
          User
          <select
            className="input input-lg"
            value={name}
            onChange={(e) => setName(e.target.value)}
          >
            {(users.length ? users : SEED_USERS.map((u) => u.name)).map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </label>
        <label className="field-stack">
          Password
          <input
            className="input input-lg"
            type="password"
            autoComplete="current-password"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="Word or number"
          />
        </label>
        {error && <p className="login-error">{error}</p>}
        {notice && <p className="login-lead">{notice}</p>}
        <button type="submit" className="btn btn-primary print-go-btn">
          Continue
        </button>
        {confirmReset ? (
          <div className="govern-note">
            <strong>Restore the default accounts?</strong>
            <p>
              Recreates {SEED_USERS.map((u) => u.name).join(', ')} with the
              default seed passwords. Accounts added on this station are
              permanently removed. Templates, labels and print history are not
              touched. Ask your admin for the current defaults.
            </p>
            <div className="govern-actions" style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  void resetUsersToDefaults()
                    .then((list) => {
                      setUsers(list.map((u) => u.name))
                      setName(list[0]?.name ?? 'admin')
                      setPin('')
                      setError('')
                      setConfirmReset(false)
                      setNotice(
                        'Default accounts restored — sign in with your team password.',
                      )
                    })
                    .catch((err: unknown) =>
                      setError(
                        err instanceof Error ? err.message : 'Reset failed',
                      ),
                    )
                }}
              >
                Yes, restore defaults
              </button>
              <button
                type="button"
                className="btn btn-subtle"
                onClick={() => setConfirmReset(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-subtle"
            onClick={() => {
              setNotice('')
              setConfirmReset(true)
            }}
          >
            Forgot password — restore default accounts
          </button>
        )}
        {sso.enabled && sso.authorizeUrl && (
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              try {
                beginSsoLogin(sso)
              } catch (err) {
                setError(err instanceof Error ? err.message : 'SSO failed')
              }
            }}
          >
            Sign in with SSO (browser)
          </button>
        )}
      </form>
    </div>
  )
}
