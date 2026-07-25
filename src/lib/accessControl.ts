/**
 * Local multi-user access control (password + roles).
 * Not SSO — on-device foundation until cloud/OIDC lands.
 *
 * Passwords are free-form: a word, a phrase or a numeric PIN all work. The
 * `pin`/`pinHash` identifiers predate word passwords and are kept for stored
 * records; user-facing copy says "password".
 *
 * Seeded team accounts (admin / peter / pear) live in SEED_USERS below.
 * Do not publish seed passwords in USER-GUIDE, STATUS, or README.
 */

export type Role = 'admin' | 'designer' | 'operator' | 'viewer'

export type AccessUser = {
  id: string
  name: string
  /** Password — word or PIN (stored as SHA-256 hex). */
  pinHash: string
  role: Role
  /** True until the user sets their own password (seeded defaults). */
  mustChangePin?: boolean
}

export type AccessSession = {
  userId: string
  name: string
  role: Role
  since: string
  mustChangePin?: boolean
}

const USERS_KEY = 'ramko-track-users-v3'
/** Prior user stores — dropped on first load so SEED_USERS reseed. */
const LEGACY_USERS_KEYS = ['ramko-track-users-v1', 'ramko-track-users-v2']
const SESSION_KEY = 'ramko-track-session-v1'
const LOCK_KEY = 'ramko-track-lock-enabled'
/**
 * One-shot admin credential push. Bump when the standing admin seed must
 * overwrite whatever hash is already in localStorage (unknown custom passwords
 * included). Stations at or above this version keep any later intentional change.
 */
export const ADMIN_PASSWORD_ROTATION = 1
const ADMIN_PASSWORD_ROTATION_KEY = 'ramko-track-admin-pw-rotation'

let migrated = false

/**
 * Legacy store bump (v1/v2 → v3). Stations holding stale admin records are
 * discarded once (and any session they backed) so the next read reseeds from
 * SEED_USERS — no console wipe required.
 */
function ensureStorageMigrated(): void {
  if (migrated) return
  migrated = true
  if (typeof localStorage === 'undefined') return
  let hadLegacy = false
  for (const key of LEGACY_USERS_KEYS) {
    if (localStorage.getItem(key) === null) continue
    localStorage.removeItem(key)
    hadLegacy = true
  }
  if (hadLegacy) localStorage.removeItem(SESSION_KEY)
}

/** Password / multi-user login available. Multi-station installs lock ON. */
export const ACCESS_LOGIN_ENABLED = true

/** Seeded defaults — passwords stay in this file only (not in training docs). */
export const SEED_USERS: ReadonlyArray<{
  id: string
  name: string
  pin: string
  role: Role
  /** Force a change on first sign-in. Off for admin so the seed works immediately. */
  mustChangePin: boolean
}> = [
  {
    id: 'u_admin',
    name: 'admin',
    pin: '6254998',
    role: 'admin',
    mustChangePin: false,
  },
  {
    id: 'u_peter',
    name: 'peter',
    pin: '7391',
    role: 'designer',
    mustChangePin: true,
  },
  {
    id: 'u_pear',
    name: 'pear',
    pin: '8642',
    role: 'designer',
    mustChangePin: true,
  },
  {
    id: 'u_matt',
    name: 'matt',
    pin: '626262',
    role: 'designer',
    mustChangePin: false,
  },
]

export const ROLE_PERMS: Record<
  Role,
  {
    design: boolean
    print: boolean
    automation: boolean
    govern: boolean
    /** Master parts database (Govern) — not public; relay + sign-in. */
    parts: boolean
    /** Indefinite research audit (login/print archive) — admin only. */
    research: boolean
    manageUsers: boolean
  }
> = {
  admin: {
    design: true,
    print: true,
    automation: true,
    govern: true,
    parts: true,
    research: true,
    manageUsers: true,
  },
  designer: {
    design: true,
    print: true,
    automation: true,
    govern: true,
    parts: true,
    research: false,
    manageUsers: false,
  },
  operator: {
    design: false,
    print: true,
    automation: true,
    govern: false,
    parts: false,
    research: false,
    manageUsers: false,
  },
  viewer: {
    design: false,
    print: false,
    automation: false,
    govern: true,
    parts: false,
    research: false,
    manageUsers: false,
  },
}

/** Passwords are words or PINs — length is the only real rule. */
export const PASSWORD_MIN = 4
export const PASSWORD_MAX = 64
export const PASSWORD_RULE = `${PASSWORD_MIN}–${PASSWORD_MAX} characters — letters, numbers or symbols`

/** Returns an error message, or null when the password is acceptable. */
export function validatePassword(password: string): string | null {
  if (password.length < PASSWORD_MIN) {
    return `Password must be at least ${PASSWORD_MIN} characters`
  }
  if (password.length > PASSWORD_MAX) {
    return `Password must be ${PASSWORD_MAX} characters or fewer`
  }
  if (password !== password.trim()) {
    return 'Password cannot start or end with a space'
  }
  // Printable ASCII keeps a password typable on every keyboard and scanner.
  if (!/^[\x20-\x7E]+$/.test(password)) {
    return 'Password can only use letters, numbers and common symbols'
  }
  return null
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
  ensureStorageMigrated()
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

function readAdminPasswordRotation(): number {
  if (typeof localStorage === 'undefined') return ADMIN_PASSWORD_ROTATION
  const raw = localStorage.getItem(ADMIN_PASSWORD_ROTATION_KEY)
  if (raw === null) return 0
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

function writeAdminPasswordRotation(version: number): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(ADMIN_PASSWORD_ROTATION_KEY, String(version))
}

/**
 * Force-set the admin hash to the current seed when the station has not yet
 * applied ADMIN_PASSWORD_ROTATION. Does not touch non-admin accounts.
 */
async function applyAdminPasswordRotation(
  users: AccessUser[],
): Promise<{ users: AccessUser[]; dirty: boolean }> {
  if (readAdminPasswordRotation() >= ADMIN_PASSWORD_ROTATION) {
    return { users, dirty: false }
  }
  const adminSeed = SEED_USERS.find((s) => s.name === 'admin')!
  const adminSeedHash = await sha256Hex(adminSeed.pin)
  let dirty = false
  const next = users.map((u) => {
    if (normalizeName(u.name) !== 'admin') return u
    dirty = true
    return {
      ...u,
      name: 'admin',
      pinHash: adminSeedHash,
      role: 'admin' as const,
      mustChangePin: adminSeed.mustChangePin,
    }
  })
  writeAdminPasswordRotation(ADMIN_PASSWORD_ROTATION)
  return { users: next, dirty }
}

async function seedFreshInstall(): Promise<AccessUser[]> {
  const users: AccessUser[] = []
  for (const seed of SEED_USERS) {
    users.push({
      id: seed.id,
      name: seed.name,
      pinHash: await sha256Hex(seed.pin),
      role: seed.role,
      mustChangePin: seed.mustChangePin,
    })
  }
  saveUsers(users)
  writeAdminPasswordRotation(ADMIN_PASSWORD_ROTATION)
  for (const u of users) {
    notifyUserCreated(u, { createdBy: 'system', source: 'seed' })
  }
  return users
}

/**
 * Audit + Sheets queue for a newly created account.
 * No passwords/PINs ever leave the device into the Sheet.
 */
function notifyUserCreated(
  user: AccessUser,
  opts: { createdBy: string; source: string },
) {
  if (typeof window === 'undefined') return
  const created_at = new Date().toISOString()
  void import('./audit')
    .then(({ appendAudit }) => {
      const entries = appendAudit({
        user: opts.createdBy,
        role: getSession()?.role || 'admin',
        action: 'user_created',
        detail: `account ${user.name} (${user.role})`,
        station:
          typeof navigator !== 'undefined'
            ? navigator.platform || undefined
            : undefined,
        meta: {
          createdUsername: user.name,
          createdRole: user.role,
          createdBy: opts.createdBy,
          success: true,
        },
      })
      void import('./auditSync').then(({ pushAuditEntryOptional }) => {
        pushAuditEntryOptional(entries[0]!)
      })
    })
    .catch(() => {
      /* audit optional during early boot */
    })
  void import('./googleSheetsAudit')
    .then(({ queueSheetUser }) => {
      queueSheetUser({
        username: user.name,
        role: user.role,
        created_at,
        created_by: opts.createdBy,
        active: true,
        source: opts.source,
      })
    })
    .catch(() => {
      /* Sheets optional until Connect */
    })
}

/**
 * Recovery: wipe stored users + session and reseed the team defaults.
 * Used by Govern → Advanced and the sign-in screen when a password is lost.
 * Any locally added accounts are destroyed.
 */
export async function resetUsersToDefaults(): Promise<AccessUser[]> {
  ensureStorageMigrated()
  localStorage.removeItem(USERS_KEY)
  for (const key of LEGACY_USERS_KEYS) localStorage.removeItem(key)
  localStorage.removeItem(SESSION_KEY)
  return seedFreshInstall()
}

/**
 * Ensure admin / peter / pear / matt exist. Migrates legacy "Admin" → admin once.
 * Admin standing-password pushes use ADMIN_PASSWORD_ROTATION (not hash matching).
 * Non-admin pinHashes are never overwritten here.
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

  const rotated = await applyAdminPasswordRotation(users)
  users = rotated.users
  if (rotated.dirty) dirty = true

  const byName = new Set(users.map((u) => normalizeName(u.name)))
  const newlySeeded: AccessUser[] = []
  for (const seed of SEED_USERS) {
    if (byName.has(normalizeName(seed.name))) continue
    const created: AccessUser = {
      id: seed.id,
      name: seed.name,
      pinHash: await sha256Hex(seed.pin),
      role: seed.role,
      mustChangePin: seed.mustChangePin,
    }
    users = [...users, created]
    newlySeeded.push(created)
    byName.add(normalizeName(seed.name))
    dirty = true
  }

  if (dirty) saveUsers(users)
  for (const u of newlySeeded) {
    notifyUserCreated(u, { createdBy: 'system', source: 'seed_missing' })
  }
  return users
}

/** @deprecated Use ensureSeedUsers — kept for call-site compatibility. */
export async function ensureDefaultAdmin(): Promise<AccessUser[]> {
  return ensureSeedUsers()
}

export function getSession(): AccessSession | null {
  ensureStorageMigrated()
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const session = JSON.parse(raw) as AccessSession
    if (!session?.userId) {
      localStorage.removeItem(SESSION_KEY)
      return null
    }
    // A session left over from a reseed points at an account that no longer
    // exists — show the sign-in screen instead of a half-broken session.
    const users = loadUsers()
    if (users.length && !users.some((u) => u.id === session.userId)) {
      localStorage.removeItem(SESSION_KEY)
      return null
    }
    return session
  } catch {
    localStorage.removeItem(SESSION_KEY)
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
  opts?: { createdBy?: string },
): Promise<AccessUser> {
  const users = loadUsers()
  if (users.some((u) => normalizeName(u.name) === normalizeName(name))) {
    throw new Error(`User “${name.trim()}” already exists`)
  }
  const invalid = validatePassword(pin)
  if (invalid) throw new Error(invalid)
  const user: AccessUser = {
    id: `u_${Date.now().toString(36)}`,
    name: name.trim(),
    pinHash: await sha256Hex(pin),
    role,
    mustChangePin: false,
  }
  saveUsers([...users, user])
  notifyUserCreated(user, {
    createdBy: opts?.createdBy || getSession()?.name || 'admin',
    source: 'add_user',
  })
  return user
}

/**
 * Set a user's password (a word or a PIN). Clears mustChangePin. Callers must
 * pass the current password unless an admin is resetting an account, which is
 * how Govern lets an admin set a password for anyone — themselves included.
 */
export async function changeUserPin(
  userId: string,
  newPin: string,
  opts?: { currentPin?: string; adminOverride?: boolean },
): Promise<AccessUser> {
  const invalid = validatePassword(newPin)
  if (invalid) throw new Error(invalid)
  const users = loadUsers()
  const idx = users.findIndex((u) => u.id === userId)
  if (idx < 0) throw new Error('User not found')
  const user = users[idx]!
  if (!opts?.adminOverride) {
    if (!opts?.currentPin) throw new Error('Current password required')
    const cur = await sha256Hex(opts.currentPin)
    if (cur !== user.pinHash) throw new Error('Current password is wrong')
  }
  if (!opts?.adminOverride) {
    for (const seed of SEED_USERS) {
      // Only defaults the team is required to move off are off-limits; the
      // admin password is a deliberate standing credential.
      if (
        seed.mustChangePin &&
        normalizeName(seed.name) === normalizeName(user.name) &&
        newPin === seed.pin
      ) {
        throw new Error('Choose a password different from the team default')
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

/**
 * Role check for user administration. Unlike `can`, this ignores the lock
 * switch — turning the lock off must not hand a viewer everyone's password.
 */
export function canManageUsers(session: AccessSession | null): boolean {
  if (!session) return false
  return ROLE_PERMS[session.role]?.manageUsers === true
}

/**
 * Admin resets someone else's password without knowing the old one. The new
 * password works immediately — the user is not asked to change it again, so
 * hand out something they are happy to keep.
 */
export async function adminSetUserPassword(
  session: AccessSession | null,
  userId: string,
  newPassword: string,
): Promise<AccessUser> {
  if (!canManageUsers(session)) {
    throw new Error('Only an admin can set another user’s password')
  }
  return changeUserPin(userId, newPassword, { adminOverride: true })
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
