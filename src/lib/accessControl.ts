/**
 * Local multi-user access control (PIN + roles).
 * Not SSO — on-device foundation until cloud/OIDC lands.
 *
 * Seeded team accounts (default PINs — change on first sign-in):
 *   admin / 4826  — full permissions
 *   peter / 7391  — designer + print
 *   pear  / 8642  — designer + print
 * Documented for the team in STATUS.md (not the public README).
 */

export type Role = 'admin' | 'designer' | 'operator' | 'viewer'

export type AccessUser = {
  id: string
  name: string
  /** 4–8 digit PIN (stored as SHA-256 hex). */
  pinHash: string
  role: Role
  /** True until the user sets their own PIN (seeded defaults). */
  mustChangePin?: boolean
}

export type AccessSession = {
  userId: string
  name: string
  role: Role
  since: string
  mustChangePin?: boolean
}

const USERS_KEY = 'ramko-track-users-v1'
const SESSION_KEY = 'ramko-track-session-v1'
const LOCK_KEY = 'ramko-track-lock-enabled'

/** PIN / multi-user login available. Multi-station installs default lock ON. */
export const ACCESS_LOGIN_ENABLED = true

/** Seeded defaults — also listed once in STATUS.md for the team. */
export const SEED_USERS: ReadonlyArray<{
  id: string
  name: string
  pin: string
  role: Role
}> = [
  { id: 'u_admin', name: 'admin', pin: '4826', role: 'admin' },
  { id: 'u_peter', name: 'peter', pin: '7391', role: 'designer' },
  { id: 'u_pear', name: 'pear', pin: '8642', role: 'designer' },
]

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
  const raw = localStorage.getItem(LOCK_KEY)
  // New installs: lock ON so named operators are required before print.
  if (raw === null) return true
  return raw === '1'
}

export function setLockEnabled(on: boolean) {
  if (!ACCESS_LOGIN_ENABLED) {
    localStorage.setItem(LOCK_KEY, '0')
    return
  }
  localStorage.setItem(LOCK_KEY, on ? '1' : '0')
}

/** Persist the multi-user default (lock ON) if never chosen. */
export function ensureLockDefault(): void {
  if (!ACCESS_LOGIN_ENABLED) return
  if (localStorage.getItem(LOCK_KEY) === null) {
    localStorage.setItem(LOCK_KEY, '1')
  }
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

function normalizeName(name: string): string {
  return name.trim().toLowerCase()
}

async function seedFreshInstall(): Promise<AccessUser[]> {
  const users: AccessUser[] = []
  for (const seed of SEED_USERS) {
    users.push({
      id: seed.id,
      name: seed.name,
      pinHash: await sha256Hex(seed.pin),
      role: seed.role,
      mustChangePin: true,
    })
  }
  saveUsers(users)
  return users
}

/**
 * Ensure admin / peter / pear exist. Migrates legacy "Admin" → admin once.
 * Never overwrites pinHash after a user has set their own PIN (mustChangePin false).
 */
export async function ensureSeedUsers(): Promise<AccessUser[]> {
  ensureLockDefault()
  let users = loadUsers()
  if (!users.length) {
    return seedFreshInstall()
  }

  let dirty = false

  users = users.map((u) => {
    if (u.name !== 'Admin') return u
    dirty = true
    return { ...u, name: 'admin', mustChangePin: u.mustChangePin ?? true }
  })

  // One-time: legacy Admin/0000 → admin/4826 (still must-change). Skip if user
  // already chose a PIN (mustChangePin === false), including a deliberate 0000.
  const weakHash = await sha256Hex('0000')
  const adminSeed = SEED_USERS.find((s) => s.name === 'admin')!
  const nextUsers: AccessUser[] = []
  for (const u of users) {
    const onLegacyWeakPin =
      normalizeName(u.name) === 'admin' &&
      u.pinHash === weakHash &&
      u.mustChangePin !== false
    if (onLegacyWeakPin) {
      dirty = true
      nextUsers.push({
        ...u,
        name: 'admin',
        pinHash: await sha256Hex(adminSeed.pin),
        role: 'admin',
        mustChangePin: true,
      })
    } else {
      nextUsers.push(u)
    }
  }
  users = nextUsers

  const byName = new Set(users.map((u) => normalizeName(u.name)))
  for (const seed of SEED_USERS) {
    if (byName.has(normalizeName(seed.name))) continue
    users = [
      ...users,
      {
        id: seed.id,
        name: seed.name,
        pinHash: await sha256Hex(seed.pin),
        role: seed.role,
        mustChangePin: true,
      },
    ]
    byName.add(normalizeName(seed.name))
    dirty = true
  }

  if (dirty) saveUsers(users)
  return users
}

/** @deprecated Use ensureSeedUsers — kept for call-site compatibility. */
export async function ensureDefaultAdmin(): Promise<AccessUser[]> {
  return ensureSeedUsers()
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
  await ensureSeedUsers()
  const users = loadUsers()
  const hash = await sha256Hex(pin)
  const user = users.find(
    (u) => normalizeName(u.name) === normalizeName(name) && u.pinHash === hash,
  )
  if (!user) return null
  const session: AccessSession = {
    userId: user.id,
    name: user.name,
    role: user.role,
    since: new Date().toISOString(),
    mustChangePin: Boolean(user.mustChangePin),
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
  if (users.some((u) => normalizeName(u.name) === normalizeName(name))) {
    throw new Error(`User “${name.trim()}” already exists`)
  }
  if (!/^\d{4,8}$/.test(pin)) {
    throw new Error('PIN must be 4–8 digits')
  }
  const user: AccessUser = {
    id: `u_${Date.now().toString(36)}`,
    name: name.trim(),
    pinHash: await sha256Hex(pin),
    role,
    mustChangePin: false,
  }
  saveUsers([...users, user])
  return user
}

/**
 * Change PIN for a user. Clears mustChangePin. Caller must verify current PIN
 * unless an admin is resetting another account.
 */
export async function changeUserPin(
  userId: string,
  newPin: string,
  opts?: { currentPin?: string; adminOverride?: boolean },
): Promise<AccessUser> {
  if (!/^\d{4,8}$/.test(newPin)) {
    throw new Error('PIN must be 4–8 digits')
  }
  const users = loadUsers()
  const idx = users.findIndex((u) => u.id === userId)
  if (idx < 0) throw new Error('User not found')
  const user = users[idx]!
  if (!opts?.adminOverride) {
    if (!opts?.currentPin) throw new Error('Current PIN required')
    const cur = await sha256Hex(opts.currentPin)
    if (cur !== user.pinHash) throw new Error('Current PIN is wrong')
  }
  if (!opts?.adminOverride) {
    for (const seed of SEED_USERS) {
      if (
        normalizeName(seed.name) === normalizeName(user.name) &&
        newPin === seed.pin
      ) {
        throw new Error('Choose a PIN different from the team default')
      }
    }
  }
  const next: AccessUser = {
    ...user,
    pinHash: await sha256Hex(newPin),
    mustChangePin: false,
  }
  const list = [...users]
  list[idx] = next
  saveUsers(list)
  const session = getSession()
  if (session?.userId === userId) {
    setSession({ ...session, mustChangePin: false })
  }
  return next
}

export function can(
  session: AccessSession | null,
  perm: keyof (typeof ROLE_PERMS)['admin'],
): boolean {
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
