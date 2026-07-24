/**
 * Local multi-user access control (PIN + roles).
 * Not SSO — on-device foundation until cloud/OIDC lands.
 */

export type Role = 'admin' | 'designer' | 'operator' | 'viewer'

export type AccessUser = {
  id: string
  name: string
  /** 4–8 digit PIN (stored as SHA-256 hex). */
  pinHash: string
  role: Role
}

export type AccessSession = {
  userId: string
  name: string
  role: Role
  since: string
}

const USERS_KEY = 'ramko-track-users-v1'
const SESSION_KEY = 'ramko-track-session-v1'
const LOCK_KEY = 'ramko-track-lock-enabled'

/** PIN / multi-user login available. Lock is still off until user enables it. */
export const ACCESS_LOGIN_ENABLED = true

export const ROLE_PERMS: Record<
  Role,
  {
    design: boolean
    print: boolean
    automation: boolean
    govern: boolean
    manageUsers: boolean
  }
> = {
  admin: {
    design: true,
    print: true,
    automation: true,
    govern: true,
    manageUsers: true,
  },
  designer: {
    design: true,
    print: true,
    automation: true,
    govern: true,
    manageUsers: false,
  },
  operator: {
    design: false,
    print: true,
    automation: true,
    govern: false,
    manageUsers: false,
  },
  viewer: {
    design: false,
    print: false,
    automation: false,
    govern: true,
    manageUsers: false,
  },
}

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text)
  const buf = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function isLockEnabled(): boolean {
  if (!ACCESS_LOGIN_ENABLED) return false
  return localStorage.getItem(LOCK_KEY) === '1'
}

export function setLockEnabled(on: boolean) {
  if (!ACCESS_LOGIN_ENABLED) {
    localStorage.setItem(LOCK_KEY, '0')
    return
  }
  localStorage.setItem(LOCK_KEY, on ? '1' : '0')
}

export function loadUsers(): AccessUser[] {
  try {
    const raw = localStorage.getItem(USERS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as AccessUser[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveUsers(users: AccessUser[]) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users))
}

export async function ensureDefaultAdmin(): Promise<AccessUser[]> {
  let users = loadUsers()
  if (users.length) return users
  const pinHash = await sha256Hex('0000')
  users = [
    {
      id: 'u_admin',
      name: 'Admin',
      pinHash,
      role: 'admin',
    },
  ]
  saveUsers(users)
  return users
}

export function getSession(): AccessSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    return JSON.parse(raw) as AccessSession
  } catch {
    return null
  }
}

export function setSession(session: AccessSession | null) {
  if (!session) localStorage.removeItem(SESSION_KEY)
  else localStorage.setItem(SESSION_KEY, JSON.stringify(session))
}

export async function loginWithPin(
  name: string,
  pin: string,
): Promise<AccessSession | null> {
  await ensureDefaultAdmin()
  const users = loadUsers()
  const hash = await sha256Hex(pin)
  const user = users.find(
    (u) => u.name.toLowerCase() === name.trim().toLowerCase() && u.pinHash === hash,
  )
  if (!user) return null
  const session: AccessSession = {
    userId: user.id,
    name: user.name,
    role: user.role,
    since: new Date().toISOString(),
  }
  setSession(session)
  return session
}

export function logout() {
  setSession(null)
}

export async function addUser(
  name: string,
  pin: string,
  role: Role,
): Promise<AccessUser> {
  const users = loadUsers()
  const user: AccessUser = {
    id: `u_${Date.now().toString(36)}`,
    name: name.trim(),
    pinHash: await sha256Hex(pin),
    role,
  }
  saveUsers([...users, user])
  return user
}

export function can(session: AccessSession | null, perm: keyof (typeof ROLE_PERMS)['admin']): boolean {
  if (!isLockEnabled()) return true
  if (!session) return false
  return ROLE_PERMS[session.role][perm]
}

/** Effective session when lock is off = open admin. */
export function effectiveSession(): AccessSession {
  const s = getSession()
  if (s) return s
  if (!isLockEnabled()) {
    return {
      userId: 'open',
      name: 'Open',
      role: 'admin',
      since: new Date().toISOString(),
    }
  }
  return {
    userId: 'none',
    name: 'Locked',
    role: 'viewer',
    since: new Date().toISOString(),
  }
}
