import { useEffect, useState } from 'react'
import {
  ensureDefaultAdmin,
  loginWithPin,
  loadUsers,
  type AccessSession,
} from '../lib/accessControl'
import { beginSsoLogin, loadSsoConfig } from '../lib/auditSync'

type Props = {
  onLoggedIn: (session: AccessSession) => void
}

export function LoginGate({ onLoggedIn }: Props) {
  const [name, setName] = useState('Admin')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [users, setUsers] = useState<string[]>([])
  const sso = loadSsoConfig()

  useEffect(() => {
    void ensureDefaultAdmin().then((list) => {
      setUsers(list.map((u) => u.name))
      setName(list[0]?.name ?? 'Admin')
    })
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const session = await loginWithPin(name, pin)
    if (!session) {
      setError('Wrong name or PIN')
      return
    }
    onLoggedIn(session)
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
          Enter your PIN to use Ramko Track on this PC.
          Default admin PIN is <strong>0000</strong> (change it in Govern).
        </p>
        <label className="field-stack">
          User
          <select
            className="input input-lg"
            value={name}
            onChange={(e) => setName(e.target.value)}
          >
            {(users.length ? users : ['Admin']).map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </label>
        <label className="field-stack">
          PIN
          <input
            className="input input-lg"
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="••••"
          />
        </label>
        {error && <p className="login-error">{error}</p>}
        <button type="submit" className="btn btn-primary print-go-btn">
          Continue
        </button>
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
        <p className="hint">
          Users: {loadUsers().map((u) => u.name).join(', ') || 'Admin'}
        </p>
      </form>
    </div>
  )
}
