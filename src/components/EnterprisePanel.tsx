import { useEffect, useState } from 'react'
import type { DataRow, LabelDocument } from '../types/label'
import {
  ACCESS_LOGIN_ENABLED,
  addUser,
  adminSetUserPassword,
  can,
  changeUserPin,
  effectiveSession,
  ensureSeedUsers,
  isLockEnabled,
  loadUsers,
  logout,
  PASSWORD_RULE,
  resetUsersToDefaults,
  SEED_USERS,
  setLockEnabled,
  validatePassword,
  type AccessSession,
  type AccessUser,
  type Role,
} from '../lib/accessControl'
import {
  getAuditSyncToken,
  getAuditSyncUrl,
  getLastAuditSyncAt,
  loadSsoConfig,
  pushAuditEntryOptional,
  saveSsoConfig,
  setAuditSyncToken,
  setAuditSyncUrl,
  syncAuditToServer,
} from '../lib/auditSync'
import {
  backupSheetUrl,
  loadBackupPrefs,
  maybeAutoBackup,
  runProtectedSheetBackup,
  type BackupPrefs,
} from '../lib/googleSheetsBackup'
import {
  auditSheetUrl,
  clearGoogleSheetsSession,
  connectGoogleSheets,
  DEFAULT_AUDIT_SPREADSHEET_ID,
  isGoogleConnected,
  isGoogleSheetsConfigured,
  loadGoogleSheetsPrefs,
  setManualSpreadsheetId,
  syncResearchAuditToSheet,
  TRACE_TAB,
  USERS_TAB,
  type GoogleSheetsPrefs,
} from '../lib/googleSheetsAudit'
import {
  importCsvAsTable,
  loadDbPrefs,
  loadLocalTable,
  runDbQuery,
  saveDbPrefs,
  type DbPrefs,
} from '../lib/dbConnect'
import {
  appendAudit,
  clearAuditLog,
  exportAuditCsv,
  loadAuditLog,
  type AuditEntry,
} from '../lib/audit'
import {
  localDayLabel,
  startOfLocalDayIso,
  summarizeTodayPrints,
  type TodayPrintSummary,
} from '../lib/printDashboard'
import {
  fetchCloudPrintEventsSince,
  summarizeCloudPrintEvents,
} from '../lib/cloudPrintEvents'
import {
  fetchRecentBugReports,
  type CloudBugReport,
} from '../lib/cloudBugReports'
import {
  loadAutomationRules,
  matchingRules,
  newRule,
  saveAutomationRules,
  type AutomationRule,
} from '../lib/automationRules'
import {
  fetchErpRows,
  loadErpPrefs,
  saveErpPrefs,
} from '../lib/erpConnect'
import { downloadText } from '../lib/exportLabel'
import {
  checkInTemplate,
  deleteLibraryEntry,
  isControlledLibraryEntry,
  isImportedLibraryEntry,
  loadLibrary,
  openLibraryTemplate,
  pullSharedTemplates,
  syncLibraryEntry,
  type ActiveLibrarySource,
  type LibraryEntry,
} from '../lib/templateLibrary'
import {
  formatSizeInches,
  importAllAsLibraryTemplates,
  prepareImport,
} from '../lib/import'
import {
  builtInMasterUrl,
  checkRelayHealth,
  detectLocalRelay,
  exportResearchAudit,
  fetchResearchAudit,
  fetchRelayCounters,
  isMasterBound,
  isMasterLocked,
  isRelayConfigured,
  loadRelayConfig,
  LOCAL_RELAY_URL,
  masterStatusLabel,
  peekCentralNext,
  saveRelayConfig,
  stationName,
  type RelayConfig,
  type ResearchAuditPage,
} from '../lib/relay'
import { counterIdForDoc, formatSerialValue } from '../lib/serial'
import {
  clearDoneJobs,
  enqueuePrint,
  loadQueue,
  queueStats,
  updateJob,
  type QueueJob,
} from '../lib/printQueue'
import { loadPrintLog, type PrintLogEntry } from '../lib/printLog'
import { sendRawTcp, isTauri } from '../lib/print'
import { ComplianceTrackPanel } from './ComplianceTrackPanel'
import { PartsMasterPanel } from './PartsMasterPanel'
import { OperatorsPanel } from './OperatorsPanel'
import type { MasterPart } from '../lib/partsMaster'

type Props = {
  doc: LabelDocument
  previewRow: DataRow
  onLoadDoc: (doc: LabelDocument, source?: ActiveLibrarySource | null) => void
  onDocChange: (patch: Partial<LabelDocument>) => void
  onErpRows: (rows: DataRow[]) => void
  onApplyBarcodeValue: (value: string) => void
  /** Put Part # + DESC on the open label. */
  onUsePart?: (part: MasterPart) => void
  onStatus: (msg: string) => void
  session: AccessSession
  /** Currently open library source (for Controlled heartbeat UI). */
  activeSource?: ActiveLibrarySource | null
  /** Clear session and return to the sign-in gate (App chrome also exposes this). */
  onLogout?: () => void
}

type GovernView =
  | 'today'
  | 'bugs'
  | 'activity'
  | 'saved'
  | 'data'
  | 'parts'
  | 'operators'
  | 'compliance'
  | 'advanced'

const VIEWS: { id: GovernView; label: string; blurb: string }[] = [
  {
    id: 'today',
    label: 'Today',
    blurb: 'Who printed how many labels today (from master audit)',
  },
  {
    id: 'bugs',
    label: 'Bugs',
    blurb: 'Floor “Report bug” submissions from every station',
  },
  {
    id: 'activity',
    label: 'Activity',
    blurb: 'Research audit — logins & prints (admin)',
  },
  {
    id: 'saved',
    label: 'Saved labels',
    blurb: 'Save local labels and centrally managed shared sources',
  },
  {
    id: 'data',
    label: 'Get data',
    blurb: 'Pull rows from a web link into Data & Print',
  },
  {
    id: 'parts',
    label: 'Parts DB',
    blurb: 'Master parts catalog — live editable file on the private relay',
  },
  {
    id: 'operators',
    label: 'Print operators',
    blurb: 'Central print codes — who printed (shared across the LAN)',
  },
  {
    id: 'compliance',
    label: 'Compliance',
    blurb: 'UDI, GHS chemical, track & trace',
  },
  {
    id: 'advanced',
    label: 'Advanced',
    blurb: 'Automation rules, retry queue, login notes',
  },
]

function actionLabel(action: string): string {
  const map: Record<string, string> = {
    print: 'Printed',
    reprint: 'Reprinted',
    save_template: 'Saved',
    save_as_template: 'Saved as new',
    load_template: 'Opened',
    library_checkin: 'Saved to library',
    library_checkout: 'Opened from library',
    import: 'Imported',
    export: 'Exported',
    erp_fetch: 'Loaded data',
    automation_run: 'Automation',
    permission_denied: 'Blocked',
    settings: 'Settings',
    clear_log: 'Cleared local recent',
    login: 'Signed in',
    login_failed: 'Sign-in failed',
    logout: 'Signed out',
  }
  return map[action] ?? action
}

function kindBadge(action: string): 'login' | 'print' | 'other' {
  if (action === 'login' || action === 'login_failed' || action === 'logout') {
    return 'login'
  }
  if (action === 'print' || action === 'reprint') return 'print'
  return 'other'
}

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 1024) return `${n || 0} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export function EnterprisePanel({
  doc,
  previewRow,
  onLoadDoc,
  onDocChange,
  onErpRows,
  onApplyBarcodeValue,
  onUsePart,
  onStatus,
  session,
  activeSource = null,
  onLogout,
}: Props) {
  const [view, setView] = useState<GovernView>('today')
  const [audit, setAudit] = useState<AuditEntry[]>(() => loadAuditLog())
  const [library, setLibrary] = useState<LibraryEntry[]>(() => loadLibrary())
  const [relayCfg, setRelayCfg] = useState<RelayConfig>(() => loadRelayConfig())
  const relayShared = isRelayConfigured(relayCfg)
  const canResearch = can(session, 'research')
  const [masterKind, setMasterKind] = useState<'linked' | 'offline' | 'unlinked'>(
    () => (isMasterBound(relayCfg) ? 'linked' : 'unlinked'),
  )
  const [research, setResearch] = useState<ResearchAuditPage | null>(null)
  const [researchLoading, setResearchLoading] = useState(false)
  const [researchErr, setResearchErr] = useState('')
  const [todaySummary, setTodaySummary] = useState<TodayPrintSummary | null>(
    null,
  )
  const [todayLoading, setTodayLoading] = useState(false)
  const [todayErr, setTodayErr] = useState('')
  const [todayAt, setTodayAt] = useState<string | null>(null)
  const [bugReports, setBugReports] = useState<CloudBugReport[]>([])
  const [bugsLoading, setBugsLoading] = useState(false)
  const [bugsErr, setBugsErr] = useState('')
  const [bugsAt, setBugsAt] = useState<string | null>(null)
  const [filterAction, setFilterAction] = useState<'all' | 'login' | 'print'>('all')
  const [filterUser, setFilterUser] = useState('')
  const [filterQ, setFilterQ] = useState('')
  const [filterSince, setFilterSince] = useState('')
  const [sizeAlert, setSizeAlert] = useState<{
    warn: boolean
    message: string
    bytes: number
    limitBytes: number
  } | null>(null)
  const [gSheets, setGSheets] = useState<GoogleSheetsPrefs>(() =>
    loadGoogleSheetsPrefs(),
  )
  const [gSheetsBusy, setGSheetsBusy] = useState(false)
  const [gSheetsMsg, setGSheetsMsg] = useState('')
  const [gSheetIdDraft, setGSheetIdDraft] = useState(
    () => loadGoogleSheetsPrefs().spreadsheetId || DEFAULT_AUDIT_SPREADSHEET_ID,
  )
  const googleConfigured = isGoogleSheetsConfigured()
  const [backupPrefs, setBackupPrefs] = useState<BackupPrefs>(() =>
    loadBackupPrefs(),
  )
  const [backupBusy, setBackupBusy] = useState(false)
  const [backupMsg, setBackupMsg] = useState('')
  const isAdmin = session.role === 'admin'
  const backupUrl = backupSheetUrl(backupPrefs)
  const [newUserName, setNewUserName] = useState('')
  const [newUserRole, setNewUserRole] = useState<Role>('operator')
  const [newUserPw, setNewUserPw] = useState('')
  const [newUserPw2, setNewUserPw2] = useState('')
  const [newUserMsg, setNewUserMsg] = useState('')
  const [rules, setRules] = useState<AutomationRule[]>(() =>
    loadAutomationRules(),
  )
  const [queue, setQueue] = useState<QueueJob[]>(() => loadQueue())
  const [printLog] = useState<PrintLogEntry[]>(() => loadPrintLog())
  const [checkInNote, setCheckInNote] = useState('')
  /** Explicit upload mode — stated at create/check-in. Default Shared / open. */
  const [uploadMode, setUploadMode] = useState<'shared' | 'controlled'>('shared')
  const [masterRefreshAt, setMasterRefreshAt] = useState<string | null>(null)
  const [masterRefreshing, setMasterRefreshing] = useState(false)
  const [packBusy, setPackBusy] = useState(false)
  const [openBusyId, setOpenBusyId] = useState<string | null>(null)
  const erpPrefs = loadErpPrefs()
  const [erpUrl, setErpUrl] = useState(erpPrefs.url)
  const [erpPath, setErpPath] = useState(erpPrefs.jsonPath)
  const [erpBusy, setErpBusy] = useState(false)
  const [dbPrefs, setDbPrefs] = useState<DbPrefs>(() => loadDbPrefs())
  const [localTableName, setLocalTableName] = useState(
    () => loadLocalTable()?.name ?? '',
  )
  const [syncUrl, setSyncUrl] = useState(() => getAuditSyncUrl())
  const [syncToken, setSyncToken] = useState(() => getAuditSyncToken())
  const [sso, setSso] = useState(() => loadSsoConfig())
  const [lockOn, setLockOn] = useState(() => isLockEnabled())
  const [users, setUsers] = useState<AccessUser[]>(() => loadUsers())
  const [pwUserId, setPwUserId] = useState('')
  const [pwNext, setPwNext] = useState('')
  const [pwConfirm, setPwConfirm] = useState('')
  const [pwReveal, setPwReveal] = useState(false)
  const [pwDone, setPwDone] = useState('')
  const [ownCurrentPw, setOwnCurrentPw] = useState('')
  const [ownNewPw, setOwnNewPw] = useState('')
  const [ownConfirmPw, setOwnConfirmPw] = useState('')
  const [ownPwMsg, setOwnPwMsg] = useState('')
  const [confirmUserReset, setConfirmUserReset] = useState(false)
  const stats = queueStats()
  const activeView = VIEWS.find((v) => v.id === view)!

  useEffect(() => {
    void ensureSeedUsers().then(setUsers)
    let cancelled = false
    async function bootMaster() {
      let cfg = loadRelayConfig()
      if (!cfg.url) {
        const found = await detectLocalRelay(cfg)
        if (cancelled) return
        if (found) {
          cfg = found
          setRelayCfg(found)
        } else {
          setRelayCfg(cfg)
          setMasterKind('unlinked')
          return
        }
      } else {
        setRelayCfg(cfg)
      }
      try {
        const health = await checkRelayHealth(cfg)
        if (!cancelled) {
          setMasterKind('linked')
          const r = health.research
          if (r) {
            setSizeAlert({
              warn: Boolean(r.warn || r.warnLarge),
              message: r.message || '',
              bytes: Number(r.bytes) || 0,
              limitBytes: Number(r.limitBytes) || 0,
            })
          }
        }
      } catch {
        if (!cancelled) setMasterKind('offline')
      }
    }
    void bootMaster()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!canResearch || view !== 'activity' || masterKind !== 'linked') return
    let cancelled = false
    setResearchLoading(true)
    setResearchErr('')
    void fetchResearchAudit({
      action: filterAction === 'all' ? undefined : filterAction,
      user: filterUser.trim() || undefined,
      q: filterQ.trim() || undefined,
      since: filterSince ? new Date(filterSince).toISOString() : undefined,
      limit: 200,
      offset: 0,
    })
      .then((page) => {
        if (cancelled) return
        setResearch(page)
        setSizeAlert({
          warn: Boolean(page.warn || page.warnLarge),
          message: page.message || '',
          bytes: Number(page.bytes) || 0,
          limitBytes: Number(page.limitBytes) || 0,
        })
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setResearch(null)
        setResearchErr(err instanceof Error ? err.message : 'Could not load research log')
      })
      .finally(() => {
        if (!cancelled) setResearchLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [
    canResearch,
    view,
    masterKind,
    filterAction,
    filterUser,
    filterQ,
    filterSince,
  ])

  /** Today dashboard — prefer Firestore printEvents (plant-wide), then relay, then local. */
  useEffect(() => {
    if (view !== 'today') return
    let cancelled = false
    let timer: number | undefined

    async function loadToday() {
      setTodayLoading(true)
      setTodayErr('')
      const since = startOfLocalDayIso()
      try {
        const cloud = await fetchCloudPrintEventsSince(since, { limit: 2000 })
        if (cancelled) return
        if (cloud.length > 0) {
          setTodaySummary(summarizeCloudPrintEvents(cloud))
          setTodayAt(new Date().toISOString())
          setTodayErr('')
          return
        }
        // Empty cloud: still try relay research for older stations / migration.
        if (canResearch && masterKind === 'linked') {
          const page = await fetchResearchAudit({
            since,
            limit: 2000,
            offset: 0,
          })
          if (cancelled) return
          setTodaySummary(summarizeTodayPrints(page.entries || []))
          setTodayAt(new Date().toISOString())
          setSizeAlert({
            warn: Boolean(page.warn || page.warnLarge),
            message: page.message || '',
            bytes: Number(page.bytes) || 0,
            limitBytes: Number(page.limitBytes) || 0,
          })
          setTodayErr(
            page.entries?.length
              ? ''
              : 'No cloud prints yet today — showing master research log (empty or older).',
          )
        } else {
          if (cancelled) return
          setTodaySummary(summarizeTodayPrints(loadAuditLog()))
          setTodayAt(new Date().toISOString())
          setTodayErr(
            'No Firestore prints yet today — showing this station’s recent log. Print once to populate the cloud.',
          )
        }
      } catch (err: unknown) {
        if (cancelled) return
        try {
          if (canResearch && masterKind === 'linked') {
            const page = await fetchResearchAudit({
              since,
              limit: 2000,
              offset: 0,
            })
            if (cancelled) return
            setTodaySummary(summarizeTodayPrints(page.entries || []))
            setTodayErr(
              err instanceof Error
                ? `Cloud unavailable (${err.message}) — showing master research log.`
                : 'Cloud unavailable — showing master research log.',
            )
          } else {
            setTodaySummary(summarizeTodayPrints(loadAuditLog()))
            setTodayErr(
              err instanceof Error
                ? `Cloud unavailable (${err.message}) — showing this station only.`
                : 'Cloud unavailable — showing this station only.',
            )
          }
        } catch {
          setTodaySummary(summarizeTodayPrints(loadAuditLog()))
          setTodayErr(
            err instanceof Error
              ? `${err.message} — showing this station’s recent prints only.`
              : 'Could not load Today — showing this station only.',
          )
        }
        setTodayAt(new Date().toISOString())
      } finally {
        if (!cancelled) setTodayLoading(false)
      }
    }

    void loadToday()
    timer = window.setInterval(() => {
      void loadToday()
    }, 60_000)
    return () => {
      cancelled = true
      if (timer) window.clearInterval(timer)
    }
  }, [view, canResearch, masterKind])

  /** Floor bug reports from Firestore. */
  useEffect(() => {
    if (view !== 'bugs') return
    let cancelled = false
    async function loadBugs() {
      setBugsLoading(true)
      setBugsErr('')
      try {
        const rows = await fetchRecentBugReports({ limit: 80 })
        if (cancelled) return
        setBugReports(rows)
        setBugsAt(new Date().toISOString())
      } catch (err: unknown) {
        if (cancelled) return
        setBugsErr(
          err instanceof Error
            ? err.message
            : 'Could not load bug reports from cloud',
        )
      } finally {
        if (!cancelled) setBugsLoading(false)
      }
    }
    void loadBugs()
    return () => {
      cancelled = true
    }
  }, [view])

  useEffect(() => {
    const onChange = () => setLibrary(loadLibrary())
    window.addEventListener('ramko-library-changed', onChange)
    return () => window.removeEventListener('ramko-library-changed', onChange)
  }, [])

  function refreshAll() {
    setAudit(loadAuditLog())
    setLibrary(loadLibrary())
    setRules(loadAutomationRules())
    setQueue(loadQueue())
  }

  // Falls back to the signed-in admin so the form is useful before a pick.
  const pwTarget =
    users.find((u) => u.id === pwUserId) ??
    users.find((u) => u.id === session.userId) ??
    users[0]

  function saveUserPassword() {
    if (!pwTarget) {
      onStatus('No user selected')
      return
    }
    if (pwNext !== pwConfirm) {
      setPwDone('')
      onStatus('Passwords do not match')
      return
    }
    const invalid = validatePassword(pwNext)
    if (invalid) {
      setPwDone('')
      onStatus(invalid)
      return
    }
    // An admin never needs the account's current password.
    void adminSetUserPassword(session, pwTarget.id, pwNext)
      .then(() => {
        setUsers(loadUsers())
        setPwNext('')
        setPwConfirm('')
        setPwReveal(false)
        const self = pwTarget.id === session.userId
        setPwDone(
          self
            ? 'Your password is saved — use it at the next sign-in.'
            : `Password saved for ${pwTarget.name}. Tell them their new password.`,
        )
        log('settings', `password set for ${pwTarget.name}`)
        onStatus(`Password updated for ${pwTarget.name}`)
      })
      .catch((err: unknown) => {
        setPwDone('')
        onStatus(
          err instanceof Error ? err.message : 'Could not save password',
        )
      })
  }

  function log(
    action: Parameters<typeof appendAudit>[0]['action'],
    detail: string,
  ) {
    const s = effectiveSession()
    const entries = appendAudit({
      user: s.name,
      role: s.role,
      action,
      detail,
      station: stationName(),
    })
    setAudit(entries)
    pushAuditEntryOptional(entries[0]!)
  }

  async function handleGoogleConnect() {
    setGSheetsBusy(true)
    setGSheetsMsg('')
    try {
      if (gSheetIdDraft.trim()) setManualSpreadsheetId(gSheetIdDraft.trim())
      const prefs = await connectGoogleSheets()
      setGSheets(prefs)
      setGSheetIdDraft(prefs.spreadsheetId)
      setGSheetsMsg(
        prefs.email
          ? `Connected as ${prefs.email} · MasterDataBaseGH (${TRACE_TAB} + ${USERS_TAB})`
          : `Connected · ${TRACE_TAB} + ${USERS_TAB} ready`,
      )
      onStatus('Google connected — print/user trace syncs automatically')
      log('settings', 'Google Sheets print-trace connected')
    } catch (err: unknown) {
      setGSheetsMsg(err instanceof Error ? err.message : 'Google connect failed')
      onStatus(err instanceof Error ? err.message : 'Google connect failed')
    } finally {
      setGSheetsBusy(false)
    }
  }

  async function handleProtectedBackup() {
    if (!isAdmin) {
      setBackupMsg('Only an admin can run the protected backup')
      return
    }
    setBackupBusy(true)
    setBackupMsg('')
    try {
      const result = await runProtectedSheetBackup({ note: 'manual' })
      setBackupPrefs(loadBackupPrefs())
      setBackupMsg(
        `Backed up ${result.templates} templates · ${result.serials} serials · ${result.users} users`,
      )
      onStatus(
        `Protected Sheet backup done (${result.templates} templates)`,
      )
      log('settings', `Protected Sheet backup ${result.snapshotId}`)
    } catch (err: unknown) {
      setBackupMsg(err instanceof Error ? err.message : 'Backup failed')
      onStatus(err instanceof Error ? err.message : 'Backup failed')
    } finally {
      setBackupBusy(false)
    }
  }

  async function handleGoogleSync() {
    setGSheetsBusy(true)
    setGSheetsMsg('')
    try {
      if (gSheetIdDraft.trim() && gSheetIdDraft.trim() !== gSheets.spreadsheetId) {
        setManualSpreadsheetId(gSheetIdDraft.trim())
      }
      const result = await syncResearchAuditToSheet({
        spreadsheetId: gSheetIdDraft.trim() || undefined,
      })
      const prefs = loadGoogleSheetsPrefs()
      setGSheets(prefs)
      setGSheetIdDraft(prefs.spreadsheetId)
      setGSheetsMsg(
        `Synced ${result.added} event(s) → ${TRACE_TAB} · ${result.usersSynced} user row(s) → ${USERS_TAB} (${result.source})`,
      )
      onStatus(
        result.added || result.usersSynced
          ? `Sheet: +${result.added} events, ${result.usersSynced} user(s)`
          : 'Google Sheet already up to date',
      )
      log(
        'settings',
        `Google Sheets sync +${result.added} events / ${result.usersSynced} users`,
      )
    } catch (err: unknown) {
      setGSheetsMsg(err instanceof Error ? err.message : 'Sheet sync failed')
      onStatus(err instanceof Error ? err.message : 'Sheet sync failed')
    } finally {
      setGSheetsBusy(false)
    }
  }

  async function handleAddUser() {
    setNewUserMsg('')
    if (!newUserName.trim()) {
      setNewUserMsg('Enter a username')
      return
    }
    if (newUserPw !== newUserPw2) {
      setNewUserMsg('Passwords do not match')
      return
    }
    try {
      const user = await addUser(newUserName, newUserPw, newUserRole, {
        createdBy: session.name,
      })
      setUsers(loadUsers())
      setNewUserName('')
      setNewUserPw('')
      setNewUserPw2('')
      setNewUserMsg(
        `Added ${user.name} (${user.role}) — queued for Google Sheet Users tab`,
      )
      onStatus(`User ${user.name} created`)
      // user_created audit + Sheet queue already fired inside addUser()
    } catch (err: unknown) {
      setNewUserMsg(err instanceof Error ? err.message : 'Could not add user')
    }
  }

  function handleGoogleDisconnect() {
    clearGoogleSheetsSession()
    const prefs = loadGoogleSheetsPrefs()
    setGSheets(prefs)
    setGSheetsMsg('Disconnected Google session (Sheet kept in your Drive)')
    onStatus('Google session cleared')
    log('settings', 'Google Sheets audit disconnected')
  }

  async function downloadResearch(format: 'csv' | 'json' | 'jsonl') {
    try {
      const { blob, filename, warnLarge } = await exportResearchAudit({
        format,
        action: filterAction === 'all' ? undefined : filterAction,
        user: filterUser.trim() || undefined,
        q: filterQ.trim() || undefined,
        since: filterSince ? new Date(filterSince).toISOString() : undefined,
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.click()
      URL.revokeObjectURL(url)
      onStatus(
        warnLarge
          ? `Exported ${filename} — research log is over the soft size limit (not deleted)`
          : `Exported ${filename}`,
      )
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Export failed')
    }
  }

  async function handleChangeOwnPassword() {
    setOwnPwMsg('')
    if (ownNewPw !== ownConfirmPw) {
      setOwnPwMsg('New passwords do not match')
      return
    }
    const invalid = validatePassword(ownNewPw)
    if (invalid) {
      setOwnPwMsg(invalid)
      return
    }
    try {
      await changeUserPin(session.userId, ownNewPw, {
        currentPin: ownCurrentPw,
      })
      setUsers(loadUsers())
      setOwnCurrentPw('')
      setOwnNewPw('')
      setOwnConfirmPw('')
      setOwnPwMsg('Your password is updated')
      onStatus('Password updated')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not set password'
      setOwnPwMsg(msg)
      onStatus(msg)
    }
  }

  async function refreshMasterSources(announce = false) {
    if (!isRelayConfigured(relayCfg)) {
      if (announce) onStatus('Set a Central master URL before refreshing sources')
      return
    }
    setMasterRefreshing(true)
    try {
      await checkRelayHealth(relayCfg)
      const result = await pullSharedTemplates()
      await fetchRelayCounters(relayCfg)
      setLibrary(loadLibrary())
      setMasterKind('linked')
      setMasterRefreshAt(new Date().toISOString())
      if (announce) {
        onStatus(
          result.added || result.updated
            ? `Refreshed central master: ${result.added} added, ${result.updated} updated`
            : 'Central master sources are up to date',
        )
      }
    } catch (err) {
      setMasterKind('offline')
      if (announce) {
        onStatus(err instanceof Error ? err.message : 'Central master is offline')
      }
    } finally {
      setMasterRefreshing(false)
    }
  }

  useEffect(() => {
    if (!relayCfg.url) return
    void refreshMasterSources(false)
    const timer = window.setInterval(() => void refreshMasterSources(false), 25_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshMasterSources(false)
    }
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
    // Refresh only when the configured central endpoint changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relayCfg.url])

  async function handleCheckIn() {
    if (!can(session, 'govern')) {
      onStatus('No permission to save to library')
      return
    }
    if (uploadMode === 'controlled' && !doc.serial) {
      onStatus(
        'Turn on Auto-increment barcode / serial (Data & Print) before uploading as Controlled',
      )
      return
    }
    if (!relayCfg.url && uploadMode === 'shared') {
      // Local-only shared save is fine.
    }
    const masterSource =
      uploadMode === 'controlled'
        ? {
            enabled: true as const,
            counterId: counterIdForDoc(doc) ?? undefined,
            serialField: doc.serial?.field,
            createdAt: new Date().toISOString(),
            createdBy: session.name,
          }
        : ({ enabled: false } as const)
    const publishToRelay = Boolean(relayCfg.url)
    const entry = checkInTemplate(
      doc,
      session.name,
      checkInNote,
      activeSource?.templateId,
      undefined,
      masterSource,
      publishToRelay,
    )
    setLibrary(loadLibrary())
    if (publishToRelay) {
      try {
        await syncLibraryEntry(entry, masterSource)
        setMasterRefreshAt(new Date().toISOString())
        setMasterKind('linked')
      } catch (err) {
        onStatus(
          `Saved locally, but upload to master failed: ${
            err instanceof Error ? err.message : 'central relay unavailable'
          }`,
        )
        return
      }
    }
    log(
      'library_checkin',
      `${entry.name} v${entry.versions[0]?.version} (${uploadMode})`,
    )
    setCheckInNote('')
    setUploadMode('shared')
    void refreshMasterSources(false)
    onStatus(
      uploadMode === 'controlled'
        ? `Published “${entry.name}” as Controlled / sequential (cloud never-repeat · exclusive edit)`
        : publishToRelay
          ? `Published “${entry.name}” as Shared / open (anyone can open; no exclusive lock)`
          : `Saved “${entry.name}” to this station’s library`,
    )
    if (isAdmin && isGoogleConnected()) {
      void maybeAutoBackup('library_checkin').then((result) => {
        if (!result) return
        setBackupPrefs(loadBackupPrefs())
      })
    }
  }

  async function handleOpenLibrary(id: string, preferReadonly = false) {
    if (openBusyId) return
    setOpenBusyId(id)
    try {
      const result = await openLibraryTemplate(id, session.name, {
        preferReadonly,
      })
      setLibrary(loadLibrary())
      if (!result.ok && result.conflict) {
        onLoadDoc(result.doc, result.source)
        log(
          'library_checkout',
          `${id} blocked — checked out by ${result.checkedOutBy}`,
        )
        onStatus(
          `Checked out by ${result.checkedOutBy} — opened read-only. Print still needs this computer’s exclusive template lock.`,
        )
        return
      }
      if (!result.ok) return
      onLoadDoc(result.doc, result.source)
      log(
        'library_checkout',
        result.source.controlled
          ? `${id} Controlled ${result.source.mode}`
          : `${id} Shared open`,
      )
      onStatus(
        result.source.controlled
          ? result.source.mode === 'edit'
            ? 'Opened Controlled template from server — exclusive edit · heartbeat while open'
            : 'Opened Controlled template read-only from server'
          : 'Opened shared label — edit it, then Save again when done',
      )
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Could not open saved label')
    } finally {
      setOpenBusyId(null)
    }
  }

  async function handleImportPackAsTemplates(file: File) {
    if (!can(session, 'govern')) {
      onStatus('No permission to save to library')
      return
    }
    try {
      setPackBusy(true)
      const prepared = await prepareImport(file)
      const items =
        prepared.kind === 'pick'
          ? prepared.items
          : [
              {
                path: file.name,
                name: file.name,
                format: prepared.result.format,
              },
            ]
      const load =
        prepared.kind === 'pick'
          ? prepared.load
          : async () => prepared.result
      const { saved, updated, failed, total } = await importAllAsLibraryTemplates(
        items,
        load,
        { author: session.name, packName: file.name },
      )
      setLibrary(loadLibrary())
      void refreshMasterSources(false)
      const failNote = failed.length ? ` · ${failed.length} failed` : ''
      log(
        'import',
        `pack→templates: ${file.name} (+${saved} ~${updated}${failNote})`,
      )
      onStatus(
        `Saved ${saved + updated} of ${total} labels as Ramko templates` +
          (updated ? ` (${updated} updated)` : '') +
          failNote,
      )
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Pack import failed')
    } finally {
      setPackBusy(false)
    }
  }

  async function handleErpFetch() {
    if (!erpUrl.trim()) {
      onStatus('Paste a web link that returns JSON or CSV rows')
      return
    }
    setErpBusy(true)
    try {
      saveErpPrefs(erpUrl.trim(), erpPath.trim())
      const result = await fetchErpRows(erpUrl.trim(), {
        jsonPath: erpPath.trim() || undefined,
      })
      onErpRows(result.rows)
      log('erp_fetch', `${result.rows.length} rows from ${result.source}`)
      onStatus(
        `Loaded ${result.rows.length} rows — switch to Data & Print to preview and print`,
      )
      setView('activity')
    } catch (e) {
      onStatus(e instanceof Error ? e.message : 'Could not load data')
      log('erp_fetch', `error: ${e instanceof Error ? e.message : 'fail'}`)
    } finally {
      setErpBusy(false)
    }
  }

  function saveRules(next: AutomationRule[]) {
    setRules(next)
    saveAutomationRules(next)
    log('settings', `Automation rules updated (${next.length})`)
  }

  function runManualRules() {
    const matched = matchingRules('manual', doc.sampleData)
    if (!matched.length) {
      onStatus('No enabled manual rules match')
      return
    }
    for (const r of matched) {
      log('automation_run', `${r.name} → ${r.action}`)
    }
    onStatus(`Ran ${matched.length} automation rule(s)`)
  }

  function enqueueCurrent() {
    const job = enqueuePrint({
      labelName: doc.name,
      payload: '',
      lang: 'zpl',
      host: '192.168.1.50',
      port: 9100,
      maxAttempts: 5,
    })
    setQueue(loadQueue())
    onStatus(`Queued job ${job.id}`)
  }

  async function drainQueue() {
    if (!isTauri()) {
      onStatus('Retry queue needs the desktop app')
      return
    }
    let jobs = loadQueue()
    for (const job of jobs) {
      if (job.status !== 'pending' && job.status !== 'failed') continue
      if (!job.payload.trim()) {
        updateJob(job.id, {
          status: 'failed',
          lastError: 'Empty payload — print from Data & Print instead',
        })
        continue
      }
      try {
        updateJob(job.id, { status: 'running', attempts: job.attempts + 1 })
        await sendRawTcp(job.host, job.port, job.payload)
        updateJob(job.id, { status: 'done', lastError: undefined })
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'send failed'
        updateJob(job.id, {
          status: 'failed',
          lastError: msg,
        })
      }
    }
    setQueue(loadQueue())
    onStatus('Queue drain finished')
    refreshAll()
  }

  return (
    <div className="enterprise-panel govern-panel">
      <header className="govern-hero">
        <h2 className="govern-hero-title">Govern</h2>
        <p className="govern-hero-lead">
          Records and shop controls. Design in <strong>Build</strong>, print in{' '}
          <strong>Data &amp; Print</strong>.
        </p>
        <p
          className={`print-ready ${
            masterKind === 'linked'
              ? 'is-ok'
              : masterKind === 'offline'
                ? 'is-blocked'
                : ''
          }`}
          role="status"
        >
          {masterStatusLabel(
            masterKind === 'linked'
              ? 'linked'
              : masterKind === 'offline'
                ? 'offline'
                : 'unlinked',
            relayCfg,
          )}
        </p>
        {canResearch && (
          <div className="govern-actions">
            <a
              className="btn btn-primary"
              href={auditSheetUrl(gSheets)}
              target="_blank"
              rel="noopener noreferrer"
              title="Open MasterDataBaseGH print log (PrintTrace / Users)"
            >
              Open print log Sheet
            </a>
          </div>
        )}
      </header>

      <nav className="govern-nav" aria-label="Govern sections">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            className={`govern-nav-btn${view === v.id ? ' is-active' : ''}`}
            onClick={() => setView(v.id)}
          >
            {v.label}
          </button>
        ))}
      </nav>

      <p className="govern-view-blurb">{activeView.blurb}</p>

      {canResearch && sizeAlert?.warn && (
        <p className="govern-note" role="alert">
          <strong>Research log size alert:</strong>{' '}
          {sizeAlert.message ||
            `${formatBytes(sizeAlert.bytes)} of ${formatBytes(sizeAlert.limitBytes)} soft limit. Export/archive manually — nothing is auto-deleted.`}
        </p>
      )}

      {view === 'today' && (
        <section className="govern-card">
          <div className="govern-actions" style={{ justifyContent: 'space-between' }}>
            <h3 style={{ margin: 0 }}>
              Today’s prints · {todaySummary?.dayLabel || localDayLabel()}
            </h3>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={todayLoading}
              onClick={() => {
                setTodayLoading(true)
                const since = startOfLocalDayIso()
                const run = async () => {
                  try {
                    const cloud = await fetchCloudPrintEventsSince(since, {
                      limit: 2000,
                    })
                    if (cloud.length > 0) {
                      setTodaySummary(summarizeCloudPrintEvents(cloud))
                      setTodayErr('')
                    } else if (canResearch && masterKind === 'linked') {
                      const page = await fetchResearchAudit({
                        since,
                        limit: 2000,
                      })
                      setTodaySummary(summarizeTodayPrints(page.entries || []))
                      setTodayErr(
                        'No cloud prints yet today — showing master research log.',
                      )
                    } else {
                      setTodaySummary(summarizeTodayPrints(loadAuditLog()))
                      setTodayErr(
                        'No Firestore prints yet today — showing this station’s recent log.',
                      )
                    }
                    setTodayAt(new Date().toISOString())
                  } catch (err: unknown) {
                    setTodaySummary(summarizeTodayPrints(loadAuditLog()))
                    setTodayErr(
                      err instanceof Error
                        ? `${err.message} — showing this station only.`
                        : 'Refresh failed — showing this station only.',
                    )
                    setTodayAt(new Date().toISOString())
                  } finally {
                    setTodayLoading(false)
                  }
                }
                void run()
              }}
            >
              {todayLoading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
          <p className="section-lead">
            Who printed how many labels today (successful jobs). Counts come
            from Firestore <code>printEvents</code> (cloud) — every station
            shares the same total.
          </p>
          {todayErr && (
            <p className="hint" role="status">
              {todayErr}
            </p>
          )}
          {todayAt && (
            <p className="hint">
              Updated {new Date(todayAt).toLocaleTimeString()} · auto-refresh
              every 60s
            </p>
          )}
          <div className="today-dash-stats">
            <div className="today-dash-stat">
              <span className="today-dash-stat-value">
                {todaySummary?.totalLabels ?? '—'}
              </span>
              <span className="today-dash-stat-label">Labels printed</span>
            </div>
            <div className="today-dash-stat">
              <span className="today-dash-stat-value">
                {todaySummary?.totalJobs ?? '—'}
              </span>
              <span className="today-dash-stat-label">Print jobs</span>
            </div>
            <div className="today-dash-stat">
              <span className="today-dash-stat-value">
                {todaySummary?.people.length ?? '—'}
              </span>
              <span className="today-dash-stat-label">People</span>
            </div>
            <div className="today-dash-stat">
              <span className="today-dash-stat-value">
                {todaySummary?.failedJobs ?? '—'}
              </span>
              <span className="today-dash-stat-label">Failed jobs</span>
            </div>
          </div>
          {!todaySummary?.people.length && !todayLoading ? (
            <p className="hint">No successful prints recorded yet today.</p>
          ) : (
            <div className="today-dash-table-wrap">
              <table className="today-dash-table">
                <thead>
                  <tr>
                    <th>Who</th>
                    <th>Emp #</th>
                    <th>Labels</th>
                    <th>Jobs</th>
                    <th>Failed</th>
                    <th>Last print</th>
                    <th>Top label</th>
                  </tr>
                </thead>
                <tbody>
                  {(todaySummary?.people || []).map((p) => (
                    <tr key={`${p.employeeId || ''}:${p.person}`}>
                      <td>{p.person}</td>
                      <td>{p.employeeId || '—'}</td>
                      <td>
                        <strong>{p.labels}</strong>
                      </td>
                      <td>{p.jobs}</td>
                      <td>{p.failedJobs || '—'}</td>
                      <td>
                        {p.lastAt
                          ? new Date(p.lastAt).toLocaleTimeString()
                          : '—'}
                      </td>
                      <td>
                        {p.byLabel[0]
                          ? `${p.byLabel[0].label} (${p.byLabel[0].labels})`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!!todaySummary?.byLabel.length && (
            <>
              <h4 className="govern-subhead">By label today</h4>
              <ul className="today-dash-labels">
                {todaySummary.byLabel.slice(0, 12).map((l) => (
                  <li key={l.label}>
                    <span>{l.label}</span>
                    <span>
                      {l.labels} label{l.labels === 1 ? '' : 's'} · {l.jobs} job
                      {l.jobs === 1 ? '' : 's'}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {view === 'bugs' && (
        <section className="govern-card">
          <div
            className="govern-actions"
            style={{ justifyContent: 'space-between' }}
          >
            <h3 style={{ margin: 0 }}>Bug reports</h3>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={bugsLoading}
              onClick={() => {
                setBugsLoading(true)
                void fetchRecentBugReports({ limit: 80 })
                  .then((rows) => {
                    setBugReports(rows)
                    setBugsErr('')
                    setBugsAt(new Date().toISOString())
                  })
                  .catch((err: unknown) => {
                    setBugsErr(
                      err instanceof Error
                        ? err.message
                        : 'Could not load bug reports',
                    )
                  })
                  .finally(() => setBugsLoading(false))
              }}
            >
              {bugsLoading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
          <p className="section-lead">
            From the <strong>Report bug</strong> button on every station (and
            the sign-in screen). Newest first.
          </p>
          {bugsErr && (
            <p className="hint" role="status">
              {bugsErr}
            </p>
          )}
          {bugsAt && (
            <p className="hint">
              Updated {new Date(bugsAt).toLocaleTimeString()}
            </p>
          )}
          {!bugReports.length && !bugsLoading ? (
            <p className="hint">No bug reports yet.</p>
          ) : (
            <ul className="bug-report-list">
              {bugReports.map((b) => (
                <li key={b.id || `${b.atIso}:${b.message.slice(0, 24)}`}>
                  <div className="bug-report-meta">
                    <span className="doc-chip">{b.category}</span>
                    <span className="muted small">
                      {b.atIso
                        ? new Date(b.atIso).toLocaleString()
                        : '—'}
                    </span>
                    <span className="muted small">
                      {b.user}
                      {b.station ? ` · ${b.station}` : ''}
                    </span>
                  </div>
                  <p className="bug-report-msg">{b.message}</p>
                  {(b.templateName || b.part) && (
                    <p className="muted small">
                      {b.templateName ? `Label: ${b.templateName}` : null}
                      {b.templateName && b.part ? ' · ' : null}
                      {b.part ? `Part: ${b.part}` : null}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {view === 'activity' && (
        <section className="govern-card">
          <h3>Research audit</h3>
          {!canResearch ? (
            <p className="section-lead">
              Only an <strong>admin</strong> can open the research archive
              (logins, prints, exports). Ask an admin if you need a report.
            </p>
          ) : (
            <>
              <p className="section-lead">
                Indefinite login &amp; print history on the master relay
                (<code>server/data/audit/</code>). Never auto-deleted. Local
                recent list below is a short cache only.
              </p>
              {sizeAlert?.warn && (
                <p className="govern-note" role="alert">
                  <strong>Size alert:</strong> {sizeAlert.message ||
                    `Research log is ${formatBytes(sizeAlert.bytes)} (soft limit ${formatBytes(sizeAlert.limitBytes)}). Export/archive manually — nothing is deleted.`}
                </p>
              )}
              {masterKind !== 'linked' && (
                <p className="hint">
                  Link Master server URL (with token) for the full research
                  archive. Until then, only this station’s recent events are
                  shown.
                </p>
              )}
              {masterKind === 'linked' && !relayCfg.token.trim() && (
                <p className="hint">
                  Tip: set a relay <strong>token</strong> before any internet
                  tunnel, and <code>auditKey</code> on the master for AES-GCM
                  encryption at rest.
                </p>
              )}
              <div className="govern-actions govern-research-filters">
                <label className="field-stack govern-field">
                  Type
                  <select
                    className="input"
                    value={filterAction}
                    onChange={(e) =>
                      setFilterAction(e.target.value as 'all' | 'login' | 'print')
                    }
                  >
                    <option value="all">All</option>
                    <option value="login">Login</option>
                    <option value="print">Print</option>
                  </select>
                </label>
                <label className="field-stack govern-field">
                  User
                  <input
                    className="input"
                    value={filterUser}
                    onChange={(e) => setFilterUser(e.target.value)}
                    placeholder="name"
                  />
                </label>
                <label className="field-stack govern-field">
                  Since
                  <input
                    className="input"
                    type="date"
                    value={filterSince}
                    onChange={(e) => setFilterSince(e.target.value)}
                  />
                </label>
                <label className="field-stack govern-field">
                  Search
                  <input
                    className="input"
                    value={filterQ}
                    onChange={(e) => setFilterQ(e.target.value)}
                    placeholder="sku, label, detail…"
                  />
                </label>
              </div>
              <div className="govern-actions">
                <a
                  className="btn btn-primary"
                  href={auditSheetUrl(gSheets)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open MasterDataBaseGH print log (PrintTrace / Users)"
                >
                  Open print log Sheet
                </a>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={masterKind !== 'linked'}
                  onClick={() => void downloadResearch('csv')}
                >
                  Export CSV
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={masterKind !== 'linked'}
                  onClick={() => void downloadResearch('json')}
                >
                  Export JSON
                </button>
                <button
                  type="button"
                  className="btn btn-subtle"
                  onClick={() => {
                    downloadText(exportAuditCsv(audit), 'ramko-local-recent.csv')
                    onStatus('Downloaded local recent CSV (not full archive)')
                  }}
                >
                  Local recent CSV
                </button>
                <button
                  type="button"
                  className="btn btn-subtle"
                  onClick={() => {
                    clearAuditLog()
                    setAudit([])
                    log('clear_log', 'local recent cleared (research archive untouched)')
                  }}
                >
                  Clear local recent
                </button>
              </div>

              <div className="govern-note">
                <strong>Google Sheet = durable print log</strong>
                <p>
                  MasterDataBaseGH holds the searchable print trace (
                  <code>{TRACE_TAB}</code>) and account roster (
                  <code>{USERS_TAB}</code>). One row per print/login/user
                  event — filter by serial, SKU, user, or date. Serial numbers
                  are still allocated only by the Mac relay (never by Sheets).
                  New users land in <code>{USERS_TAB}</code> automatically
                  after you Connect once — no per-user Sheet setup.
                </p>
                {isGoogleConnected(gSheets) && (
                  <p className="hint">
                    Connected{gSheets.email ? ` as ${gSheets.email}` : ''}
                    {gSheets.lastSyncAt
                      ? ` · last sync ${new Date(gSheets.lastSyncAt).toLocaleString()} (+${gSheets.lastSyncAdded} events)`
                      : ' · syncing on print / user create'}
                  </p>
                )}
                {!googleConfigured ? (
                  <p className="hint">
                    <strong>Connect requires setup.</strong> Prints are still
                    logged to PrintTrace by the Mac relay — this button only
                    adds browser sync. To enable it, create a Web OAuth client
                    (origins <code>http://localhost:1420</code> and{' '}
                    <code>http://127.0.0.1:1420</code>), then run{' '}
                    <code>npm run set-google-client-id -- &lt;id&gt;</code> and
                    restart the dev server. Full steps in STATUS.md.
                  </p>
                ) : (
                  <>
                    {!isGoogleConnected(gSheets) && (
                      <p className="hint">
                        One-time: <strong>Connect Google</strong> as{' '}
                        it@ramko.com → prints and new users sync by themselves.
                      </p>
                    )}
                    <label className="field-stack govern-field">
                      Spreadsheet ID (defaults to MasterDataBaseGH)
                      <input
                        className="input"
                        value={gSheetIdDraft}
                        onChange={(e) => setGSheetIdDraft(e.target.value)}
                        placeholder={DEFAULT_AUDIT_SPREADSHEET_ID}
                        disabled={gSheetsBusy}
                      />
                    </label>
                    <div className="govern-actions">
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={gSheetsBusy}
                        onClick={() => void handleGoogleConnect()}
                      >
                        {isGoogleConnected(gSheets)
                          ? 'Reconnect Google'
                          : 'Connect Google'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={gSheetsBusy || !isGoogleConnected(gSheets)}
                        onClick={() => void handleGoogleSync()}
                      >
                        {gSheetsBusy ? 'Working…' : 'Sync now'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-subtle"
                        disabled={gSheetsBusy || !gSheets.accessToken}
                        onClick={handleGoogleDisconnect}
                      >
                        Disconnect
                      </button>
                    </div>
                  </>
                )}
                {gSheetsMsg && <p className="hint">{gSheetsMsg}</p>}
              </div>

              {isAdmin && (
                <div className="govern-note">
                  <strong>Protected backup Sheet (separate from PrintTrace)</strong>
                  <p>
                    Creates or updates a private spreadsheet titled{' '}
                    <code>Ramko Track — Protected Backup</code> in the Google
                    account you Connect above. It is{' '}
                    <strong>not</strong> MasterDataBaseGH / PrintTrace — keep
                    Drive sharing on <strong>Restricted</strong> (only you /
                    trusted IT). No passwords are written — only usernames,
                    roles, template JSON, and serial next values.
                  </p>
                  {backupPrefs.lastBackupAt && (
                    <p className="hint">
                      Last backup{' '}
                      {new Date(backupPrefs.lastBackupAt).toLocaleString()}
                      {backupPrefs.lastSnapshotId
                        ? ` · ${backupPrefs.lastSnapshotId}`
                        : ''}{' '}
                      · {backupPrefs.lastTemplateCount} templates ·{' '}
                      {backupPrefs.lastSerialCount} serials ·{' '}
                      {backupPrefs.lastUserCount} users
                    </p>
                  )}
                  {!isGoogleConnected(gSheets) && (
                    <p className="hint">
                      Connect Google first (same token as the print-trace Sheet).
                    </p>
                  )}
                  <div className="govern-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={
                        backupBusy ||
                        !googleConfigured ||
                        !isGoogleConnected(gSheets)
                      }
                      onClick={() => void handleProtectedBackup()}
                    >
                      {backupBusy
                        ? 'Backing up…'
                        : 'Backup to protected Sheet'}
                    </button>
                    {backupUrl && (
                      <a
                        className="btn btn-outline"
                        href={backupUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open backup Sheet
                      </a>
                    )}
                  </div>
                  {backupMsg && <p className="hint">{backupMsg}</p>}
                </div>
              )}

              {researchLoading && <p className="hint">Loading research log…</p>}
              {researchErr && <p className="login-error">{researchErr}</p>}
              {research && (
                <p className="hint">
                  Master archive: {research.total} matching ·{' '}
                  {formatBytes(Number(research.bytes) || 0)}
                  {research.encrypted ? ' · encrypted at rest' : ''}
                  {sizeAlert && !sizeAlert.warn
                    ? ` · ${sizeAlert.message}`
                    : ''}
                </p>
              )}
              <ul className="govern-activity-list">
                {(research?.entries?.length
                  ? research.entries
                  : masterKind === 'linked'
                    ? []
                    : audit.slice(0, 50)
                ).map((e) => {
                  const kind = kindBadge(e.action)
                  return (
                    <li key={e.id}>
                      <div className="govern-activity-main">
                        <strong>
                          <span className={`govern-kind govern-kind-${kind}`}>
                            {kind === 'login'
                              ? 'Login'
                              : kind === 'print'
                                ? 'Print'
                                : 'Event'}
                          </span>{' '}
                          {actionLabel(e.action)}
                        </strong>
                        <span>{e.detail}</span>
                      </div>
                      <div className="govern-activity-meta">
                        {e.user}
                        {e.role ? ` (${e.role})` : ''}
                        {e.station ? ` · ${e.station}` : ''} ·{' '}
                        {new Date(e.at).toLocaleString()}
                        {e.meta?.success === false ? ' · failed' : ''}
                      </div>
                    </li>
                  )
                })}
                {!researchLoading &&
                  !(research?.entries?.length || (!relayShared && audit.length)) && (
                    <li className="hint">
                      Nothing yet — sign in or print a label with Master linked.
                    </li>
                  )}
              </ul>
              <p className="hint">
                Recent printer jobs on this PC: {printLog.length}
                {printLog[0]
                  ? ` · last “${printLog[0].labelName}” — reprint from Data & Print`
                  : ''}
              </p>
            </>
          )}
        </section>
      )}

      {view === 'saved' && (
        <section className="govern-card">
          <h3>Saved labels</h3>
          <p className="section-lead">
            Keep versions of the current label here. Upload mode at save:{' '}
            <strong>Shared / open</strong> or{' '}
            <strong>Controlled / sequential</strong> (cloud never-repeat
            serials — no Mac required).
          </p>
          <label className="field-stack govern-field">
            Note (optional)
            <input
              className="input input-lg"
              placeholder="e.g. Approved for line 2"
              value={checkInNote}
              onChange={(e) => setCheckInNote(e.target.value)}
            />
          </label>
          <fieldset className="govern-mode-fieldset">
            <legend>Upload mode (required)</legend>
            <label className="check">
              <input
                type="radio"
                name="upload-mode"
                checked={uploadMode === 'shared'}
                onChange={() => setUploadMode('shared')}
              />
              <span>
                <strong>Shared / open</strong> — anyone can open; no exclusive
                lock; serials from cloud
              </span>
            </label>
            <label className="check">
              <input
                type="radio"
                name="upload-mode"
                checked={uploadMode === 'controlled'}
                onChange={() => setUploadMode('controlled')}
              />
              <span>
                <strong>Controlled / sequential</strong> — cloud never-repeat
                counter · exclusive edit · no Mac required
              </span>
            </label>
            {uploadMode === 'controlled' && (
              <p className="hint">
                Numbers come from the cloud serial master. Every station shares
                one counter for this template — duplicates are blocked. Anyone
                who can save labels can enable this.
              </p>
            )}
          </fieldset>
          <button
            type="button"
            className="btn btn-primary print-go-btn"
            onClick={() => void handleCheckIn()}
          >
            {uploadMode === 'controlled'
              ? 'Upload as Controlled / sequential'
              : relayCfg.url
                ? 'Upload as Shared / open'
                : 'Save current label here'}
          </button>
          <div className="govern-note">
            <strong>Central master server</strong>
            <p>
              Run the relay on an always-on LAN host (or deploy it), then set
              every station&apos;s Master server URL. Lists refresh about every
              25 seconds. Controlled templates never print from a stale local
              copy.
            </p>
            <div className="govern-actions">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={!relayCfg.url || masterRefreshing}
                onClick={() => void refreshMasterSources(true)}
              >
                {masterRefreshing ? 'Refreshing…' : 'Refresh from master'}
              </button>
              <span className="hint">
                {masterKind === 'offline'
                  ? 'Offline — Controlled sequential print blocked; Shared / open still use local numbers.'
                  : masterRefreshAt
                    ? `Last refreshed ${new Date(masterRefreshAt).toLocaleTimeString()}`
                    : relayCfg.url
                      ? 'Connecting to central master…'
                      : 'Set a Master server URL in Govern → Advanced.'}
              </span>
            </div>
            {activeSource?.controlled && activeSource.mode === 'edit' && (
              <p className="hint">
                You hold exclusive edit on Controlled “{activeSource.templateId}
                ” — released on New / switch / sign-out / unload.
              </p>
            )}
          </div>
          <h4 className="govern-subhead">Controlled / sequential</h4>
          <ul className="govern-library-list">
            {library.filter((e) => isControlledLibraryEntry(e)).map((e) => {
              const latest = e.versions[0]
              const serial = latest?.doc.serial
              const next =
                e.masterSource?.counterId
                  ? peekCentralNext(e.masterSource.counterId)
                  : null
              const heldByOther =
                e.checkedOutBy &&
                e.checkedOutBy !== session.name &&
                !(
                  activeSource?.templateId === e.id &&
                  activeSource.mode === 'edit'
                )
              return (
                <li key={e.id}>
                  <div>
                    <strong>{e.name}</strong>
                    <span className="tpl-mode-badge is-controlled">
                      Controlled / sequential
                    </span>
                    <span className="hint">
                      {' '}
                      · {latest ? formatSizeInches(latest.doc.size.w, latest.doc.size.h) : 'unknown size'}
                      {serial
                        ? ` · ${serial.field} · next ${
                            next === null
                              ? 'loading from server'
                              : formatSerialValue(serial, next)
                          } (preview only)`
                        : ' · no serial field'}
                      {heldByOther
                        ? ` · Checked out by ${e.checkedOutBy}`
                        : masterKind === 'offline'
                          ? ' · server offline'
                          : ' · live from server'}
                    </span>
                  </div>
                  <div className="govern-actions">
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={openBusyId === e.id || Boolean(heldByOther)}
                      onClick={() => void handleOpenLibrary(e.id)}
                      title={
                        heldByOther
                          ? `Checked out by ${e.checkedOutBy}`
                          : 'Fetch latest from server and check out for edit'
                      }
                    >
                      {openBusyId === e.id
                        ? 'Opening…'
                        : heldByOther
                          ? `Checked out by ${e.checkedOutBy}`
                          : 'Open for edit'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-subtle btn-sm"
                      disabled={openBusyId === e.id}
                      onClick={() => void handleOpenLibrary(e.id, true)}
                    >
                      Print-only
                    </button>
                  </div>
                </li>
              )
            })}
            {!library.some((e) => isControlledLibraryEntry(e)) && (
              <li className="hint">
                No Controlled templates yet — an admin chooses Controlled /
                sequential at upload after linking the master relay.
              </li>
            )}
          </ul>
          <label className={`btn btn-outline${packBusy ? ' is-disabled' : ''}`}>
            {packBusy
              ? 'Importing pack…'
              : 'Import BarTender zip → Ramko templates'}
            <input
              type="file"
              accept=".zip,application/zip,application/x-zip-compressed"
              hidden
              disabled={packBusy}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void handleImportPackAsTemplates(file)
              }}
            />
          </label>
          {relayShared && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                void pullSharedTemplates()
                  .then(({ added, updated }) => {
                    setLibrary(loadLibrary())
                    if (added || updated) {
                      onStatus(
                        `Shared library: ${added} added` +
                          (updated ? `, ${updated} updated` : ''),
                      )
                    } else {
                      onStatus('Shared library already up to date')
                    }
                  })
                  .catch((err: unknown) =>
                    onStatus(
                      err instanceof Error ? err.message : 'Shared library unavailable',
                    ),
                  )
              }}
            >
              Pull shared labels
            </button>
          )}
          <p className="hint">
            Zip packs become durable templates here and under Build → Templates →
            From Bartender pack ({library.filter(isImportedLibraryEntry).length}{' '}
            imported). With a central relay they are published for other browsers
            too.
          </p>
          <h4 className="govern-subhead">
            From Bartender pack
            <span className="imported-count-badge govern-imported-badge">
              {library.filter(isImportedLibraryEntry).length}
            </span>
          </h4>
          <ul className="govern-library-list">
            {library.filter(isImportedLibraryEntry).map((e) => {
              const latest = e.versions[0]
              const size = latest?.doc
                ? formatSizeInches(latest.doc.size.w, latest.doc.size.h)
                : null
              const controlled = isControlledLibraryEntry(e)
              return (
                <li key={e.id}>
                  <div>
                    <strong className="govern-import-size">
                      {size ?? e.name}
                    </strong>
                    <span
                      className={`tpl-mode-badge ${controlled ? 'is-controlled' : 'is-shared'}`}
                    >
                      {controlled ? 'Controlled / sequential' : 'Shared / open'}
                    </span>
                    <span className="hint">
                      {' '}
                      {size ? `· ${e.name} · ` : ''}
                      version {latest?.version ?? 0}
                      {e.checkedOutBy ? ` · opened by ${e.checkedOutBy}` : ''}
                    </span>
                  </div>
                  <div className="govern-actions">
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={openBusyId === e.id}
                      onClick={() => void handleOpenLibrary(e.id)}
                    >
                      {openBusyId === e.id ? 'Opening…' : 'Open'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-subtle btn-sm"
                      onClick={() => {
                        deleteLibraryEntry(e.id)
                        setLibrary(loadLibrary())
                        onStatus('Removed from library')
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              )
            })}
            {!library.filter(isImportedLibraryEntry).length && (
              <li className="hint">
                Empty — use the Import Bartender zip button above. Re-import
                refreshes sizes on existing entries.
              </li>
            )}
          </ul>
          <h4 className="govern-subhead">Your library</h4>
          <ul className="govern-library-list">
            {library
              .filter((e) => !isImportedLibraryEntry(e) && !isControlledLibraryEntry(e))
              .map((e) => (
              <li key={e.id}>
                <div>
                  <strong>{e.name}</strong>
                  <span className="tpl-mode-badge is-shared">Shared / open</span>
                  <span className="hint">
                    {' '}
                    version {e.versions[0]?.version ?? 0}
                    {e.checkedOutBy ? ` · opened by ${e.checkedOutBy}` : ''}
                  </span>
                </div>
                <div className="govern-actions">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={openBusyId === e.id}
                    onClick={() => void handleOpenLibrary(e.id)}
                  >
                    {openBusyId === e.id ? 'Opening…' : 'Open'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-subtle btn-sm"
                    onClick={() => {
                      deleteLibraryEntry(e.id)
                      setLibrary(loadLibrary())
                      onStatus('Removed from library')
                    }}
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
            {!library.filter(
              (e) => !isImportedLibraryEntry(e) && !isControlledLibraryEntry(e),
            ).length && (
              <li className="hint">
                Empty — save as Shared / open, or see Controlled list above.
              </li>
            )}
          </ul>
        </section>
      )}

      {view === 'data' && (
        <section className="govern-card">
          <h3>Get live data</h3>
          <p className="section-lead">
            Load rows into <strong>Data &amp; Print</strong>. For full SQL Server /
            ODBC on Windows, point a small middleware here — Ramko talks HTTP.
          </p>
          <label className="field-stack govern-field">
            Source
            <select
              className="input input-lg"
              value={dbPrefs.kind}
              onChange={(e) => {
                const kind = e.target.value as DbPrefs['kind']
                const next = { ...dbPrefs, kind }
                setDbPrefs(next)
                saveDbPrefs(next)
              }}
            >
              <option value="http-json">HTTP JSON / CSV URL</option>
              <option value="http-sql">HTTP SQL POST (middleware)</option>
              <option value="local-table">Local table (upload CSV)</option>
            </select>
          </label>
          {dbPrefs.kind !== 'local-table' && (
            <label className="field-stack govern-field">
              URL
              <input
                className="input input-lg"
                value={dbPrefs.url}
                onChange={(e) => {
                  const next = { ...dbPrefs, url: e.target.value }
                  setDbPrefs(next)
                }}
                placeholder="https://erp.example/api/rows"
              />
            </label>
          )}
          {dbPrefs.kind === 'http-json' && (
            <label className="field-stack govern-field">
              JSON path (optional)
              <input
                className="input input-lg"
                value={dbPrefs.jsonPath}
                onChange={(e) =>
                  setDbPrefs({ ...dbPrefs, jsonPath: e.target.value })
                }
                placeholder="data.rows"
              />
            </label>
          )}
          {dbPrefs.kind === 'http-sql' && (
            <label className="field-stack govern-field">
              SQL
              <textarea
                className="input"
                rows={3}
                value={dbPrefs.sql}
                onChange={(e) =>
                  setDbPrefs({ ...dbPrefs, sql: e.target.value })
                }
              />
            </label>
          )}
          {dbPrefs.kind === 'local-table' && (
            <>
              <p className="hint">
                Loaded table: {localTableName || 'none'} (
                {loadLocalTable()?.rows.length ?? 0} rows)
              </p>
              <label className="btn btn-outline file-btn">
                Upload CSV as table
                <input
                  type="file"
                  accept=".csv,text/csv"
                  hidden
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    if (!f) return
                    const text = await f.text()
                    const t = importCsvAsTable(f.name.replace(/\.csv$/i, ''), text)
                    setLocalTableName(t.name)
                    onStatus(`Local table “${t.name}”: ${t.rows.length} rows`)
                    e.target.value = ''
                  }}
                />
              </label>
            </>
          )}
          <label className="field-stack govern-field">
            Filter (optional) e.g. sku=ABC or name~widget
            <input
              className="input input-lg"
              value={dbPrefs.filter}
              onChange={(e) =>
                setDbPrefs({ ...dbPrefs, filter: e.target.value })
              }
            />
          </label>
          <button
            type="button"
            className="btn btn-primary print-go-btn"
            disabled={erpBusy}
            onClick={() => {
              void (async () => {
                setErpBusy(true)
                try {
                  const result = await runDbQuery(dbPrefs)
                  onErpRows(result.rows)
                  log('erp_fetch', `${result.rows.length} via ${result.source}`)
                  onStatus(
                    `Loaded ${result.rows.length} rows — open Data & Print`,
                  )
                } catch (e) {
                  onStatus(e instanceof Error ? e.message : 'Query failed')
                } finally {
                  setErpBusy(false)
                }
              })()
            }}
          >
            {erpBusy ? 'Loading…' : 'Run query → Data & Print'}
          </button>
          <details className="more-tools">
            <summary>Legacy ERP URL (same as HTTP JSON)</summary>
            <label className="field-stack govern-field">
              URL
              <input
                className="input"
                value={erpUrl}
                onChange={(e) => setErpUrl(e.target.value)}
              />
            </label>
            <label className="field-stack govern-field">
              JSON path
              <input
                className="input"
                value={erpPath}
                onChange={(e) => setErpPath(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="btn btn-outline"
              disabled={erpBusy}
              onClick={() => void handleErpFetch()}
            >
              Fetch (legacy)
            </button>
          </details>
        </section>
      )}

      {view === 'parts' && (
        <section className="govern-card govern-card-flush">
          <h3>Master parts database</h3>
          <PartsMasterPanel
            session={session}
            onStatus={onStatus}
            onUsePart={onUsePart}
          />
        </section>
      )}

      {view === 'operators' && (
        <section className="govern-card govern-card-flush">
          <h3>Print operators</h3>
          <OperatorsPanel session={session} onStatus={onStatus} />
        </section>
      )}

      {view === 'compliance' && (
        <section className="govern-card govern-card-flush">
          <h3>Compliance helpers</h3>
          <p className="section-lead">
            Tools for medical UDI, chemical GHS labels, and a simple item
            history. Optional — only if your labels need them.
          </p>
          <ComplianceTrackPanel
            doc={doc}
            previewRow={previewRow}
            onDocChange={onDocChange}
            onApplyBarcodeValue={onApplyBarcodeValue}
            onStatus={onStatus}
          />
        </section>
      )}

      {view === 'advanced' && (
        <section className="govern-card">
          <h3>Advanced</h3>
          <p className="section-lead">
            Most shops can ignore this. For automation and multi-user later.
          </p>

          <h4 className="govern-subhead">Master server</h4>
          <p
            className={`print-ready ${
              masterKind === 'linked'
                ? 'is-ok'
                : masterKind === 'offline'
                  ? 'is-blocked'
                  : ''
            }`}
            role="status"
          >
            {masterStatusLabel(
              masterKind === 'linked'
                ? 'linked'
                : masterKind === 'offline'
                  ? 'offline'
                  : 'unlinked',
              relayCfg,
            )}
          </p>
          <label className="field-stack govern-field">
            Master server URL
            <input
              className="input"
              value={relayCfg.url}
              disabled={isMasterLocked(relayCfg) && !can(session, 'manageUsers')}
              placeholder={builtInMasterUrl() || LOCAL_RELAY_URL}
              onChange={(e) => setRelayCfg({ ...relayCfg, url: e.target.value })}
              onBlur={() => {
                const next = saveRelayConfig(relayCfg)
                setRelayCfg(next)
                if (!next.url) {
                  setMasterKind('unlinked')
                  return
                }
                void checkRelayHealth(next)
                  .then(() => {
                    setMasterKind('linked')
                    onStatus(`Master linked — ${next.url}`)
                  })
                  .catch((err: unknown) => {
                    setMasterKind('offline')
                    onStatus(
                      err instanceof Error ? err.message : 'Master offline',
                    )
                  })
              }}
            />
          </label>
          {!relayCfg.url && builtInMasterUrl() ? (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                const next = saveRelayConfig({
                  ...relayCfg,
                  url: builtInMasterUrl(),
                })
                setRelayCfg(next)
                void checkRelayHealth(next)
                  .then(() => {
                    setMasterKind('linked')
                    onStatus(`Master linked — ${next.url}`)
                  })
                  .catch((err: unknown) => {
                    setMasterKind('offline')
                    onStatus(
                      err instanceof Error ? err.message : 'Master offline',
                    )
                  })
              }}
            >
              Use Ramko master
            </button>
          ) : null}
          {can(session, 'manageUsers') && relayCfg.url && (
            <label className="check">
              <input
                type="checkbox"
                checked={Boolean(relayCfg.masterLocked)}
                onChange={(e) => {
                  const next = saveRelayConfig({
                    ...relayCfg,
                    masterLocked: e.target.checked,
                  })
                  setRelayCfg(next)
                  onStatus(
                    e.target.checked
                      ? 'Master URL locked'
                      : 'Master URL unlocked',
                  )
                }}
              />
              Lock master URL (non-admins cannot change it)
            </label>
          )}
          <p className="hint">
            Master URL links this station to the central relay. Only templates
            uploaded as Controlled / sequential force server serials and block
            offline sequential print. Shared / open labels keep local numbers.
          </p>

          <h4 className="govern-subhead">Login (this station)</h4>
          {!ACCESS_LOGIN_ENABLED ? (
            <div className="govern-note">
              <strong>Login feature flag off</strong>
              <p>Recompile with ACCESS_LOGIN_ENABLED to use the sign-in lock.</p>
            </div>
          ) : (
            <>
              <label className="check">
                <input
                  type="checkbox"
                  checked={lockOn}
                  onChange={(e) => {
                    const on = e.target.checked
                    if (!on && !can(session, 'manageUsers')) {
                      onStatus('Only admin can turn the sign-in lock off')
                      return
                    }
                    setLockEnabled(on)
                    setLockOn(on)
                    if (!on) {
                      // Turning lock off signs out — Controlled checkout releases via App unload/switch.
                      logout()
                    }
                    onStatus(
                      on
                        ? 'Sign-in lock on — password required'
                        : 'Sign-in lock off — open access (not for multi-station)',
                    )
                  }}
                />
                Require password sign-in (recommended ON for multi-station)
              </label>
              <p className="hint">
                Session: {session.name} ({session.role}). Seeded users:{' '}
                {SEED_USERS.map((u) => u.name).join(', ')}. Default passwords
                are set by your admin (not listed in the user guide). The admin
                password is a standing credential; designers are asked to pick
                their own on first sign-in. Passwords are stored on this PC
                only, as a SHA-256 hash.
              </p>
              {lockOn && onLogout && (
                <div className="govern-actions">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={onLogout}
                  >
                    Log out
                  </button>
                </div>
              )}
              <ul className="layer-list">
                {users.map((u) => (
                  <li key={u.id}>
                    <span className="layer-kind">{u.role}</span>{' '}
                    <span className="layer-label">
                      {u.name}
                      {u.mustChangePin ? ' · still on the team password' : ''}
                    </span>
                  </li>
                ))}
              </ul>

              {can(session, 'manageUsers') && (
                <>
                  <h4 className="govern-subhead">Add user</h4>
                  <p className="hint">
                    Creates a local account and queues them for the Google Sheet{' '}
                    <code>{USERS_TAB}</code> tab (username/role only — never a
                    password). Their prints sync to <code>{TRACE_TAB}</code>{' '}
                    from the first print onward.
                  </p>
                  <label className="field-stack govern-field">
                    Username
                    <input
                      className="input"
                      value={newUserName}
                      onChange={(e) => setNewUserName(e.target.value)}
                      placeholder="e.g. jordan"
                      autoComplete="off"
                    />
                  </label>
                  <label className="field-stack govern-field">
                    Role
                    <select
                      className="input"
                      value={newUserRole}
                      onChange={(e) => setNewUserRole(e.target.value as Role)}
                    >
                      <option value="operator">operator</option>
                      <option value="designer">designer</option>
                      <option value="viewer">viewer</option>
                      <option value="admin">admin</option>
                    </select>
                  </label>
                  <label className="field-stack govern-field">
                    Password
                    <input
                      className="input"
                      type="password"
                      autoComplete="new-password"
                      value={newUserPw}
                      onChange={(e) => setNewUserPw(e.target.value)}
                      placeholder={PASSWORD_RULE}
                    />
                  </label>
                  <label className="field-stack govern-field">
                    Confirm password
                    <input
                      className="input"
                      type="password"
                      autoComplete="new-password"
                      value={newUserPw2}
                      onChange={(e) => setNewUserPw2(e.target.value)}
                    />
                  </label>
                  {newUserMsg && <p className="hint">{newUserMsg}</p>}
                  <div className="govern-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleAddUser()}
                    >
                      Add user
                    </button>
                  </div>

                  <h4 className="govern-subhead">Set a password</h4>
                  <p className="hint">
                    Pick anyone — including yourself — and give them a new
                    password. You do not need their current one. {PASSWORD_RULE}
                    .
                  </p>
                  <label className="field-stack govern-field">
                    User
                    <select
                      className="input"
                      value={pwTarget?.id ?? ''}
                      onChange={(e) => {
                        setPwUserId(e.target.value)
                        setPwDone('')
                      }}
                    >
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.role})
                          {u.id === session.userId ? ' — you' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field-stack govern-field">
                    New password
                    <input
                      className="input"
                      type={pwReveal ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Word, phrase or number"
                      value={pwNext}
                      onChange={(e) => {
                        setPwNext(e.target.value)
                        setPwDone('')
                      }}
                    />
                  </label>
                  <label className="field-stack govern-field">
                    Confirm password
                    <input
                      className="input"
                      type={pwReveal ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Repeat it"
                      value={pwConfirm}
                      onChange={(e) => {
                        setPwConfirm(e.target.value)
                        setPwDone('')
                      }}
                    />
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={pwReveal}
                      onChange={(e) => setPwReveal(e.target.checked)}
                    />
                    Show password
                  </label>
                  {pwDone && <p className="hint">{pwDone}</p>}
                  <div className="govern-actions">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={saveUserPassword}
                    >
                      Save password
                    </button>
                  </div>
                </>
              )}

              {users.some((u) => u.id === session.userId) && (
                <>
                  <h4 className="govern-subhead">Change my password</h4>
                  <p className="hint">
                    Signed in as {session.name}. {PASSWORD_RULE}. This asks for
                    your current password — admins who have forgotten it can use{' '}
                    <strong>Set a password</strong> above instead; everyone else
                    should ask an admin.
                  </p>
                  <label className="field-stack govern-field">
                    Current password
                    <input
                      className="input"
                      type="password"
                      autoComplete="current-password"
                      value={ownCurrentPw}
                      onChange={(e) => setOwnCurrentPw(e.target.value)}
                    />
                  </label>
                  <label className="field-stack govern-field">
                    New password
                    <input
                      className="input"
                      type="password"
                      autoComplete="new-password"
                      placeholder="Word, phrase or number"
                      value={ownNewPw}
                      onChange={(e) => setOwnNewPw(e.target.value)}
                    />
                  </label>
                  <label className="field-stack govern-field">
                    Confirm new password
                    <input
                      className="input"
                      type="password"
                      autoComplete="new-password"
                      placeholder="Repeat it"
                      value={ownConfirmPw}
                      onChange={(e) => setOwnConfirmPw(e.target.value)}
                    />
                  </label>
                  {ownPwMsg && <p className="hint">{ownPwMsg}</p>}
                  <div className="govern-actions">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => void handleChangeOwnPassword()}
                    >
                      Save my password
                    </button>
                  </div>
                </>
              )}
              {can(session, 'manageUsers') && (
                <div className="govern-note">
                  <strong>Reset users to defaults</strong>
                  <p>
                    Restores {SEED_USERS.map((u) => u.name).join(', ')} with the
                    default seed passwords. Any accounts added on this station
                    are permanently removed and everyone is signed out.
                  </p>
                  <div className="govern-actions" style={{ marginTop: 8 }}>
                    {confirmUserReset ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => {
                            void resetUsersToDefaults()
                              .then(() => {
                                onStatus(
                                  'Users reset to defaults — signing out',
                                )
                                window.location.reload()
                              })
                              .catch((err: unknown) =>
                                onStatus(
                                  err instanceof Error
                                    ? err.message
                                    : 'Reset failed',
                                ),
                              )
                          }}
                        >
                          Yes, reset users
                        </button>
                        <button
                          type="button"
                          className="btn btn-subtle"
                          onClick={() => setConfirmUserReset(false)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => setConfirmUserReset(true)}
                      >
                        Reset users to defaults…
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          <h4 className="govern-subhead">Shared audit sync</h4>
          <p className="hint">
            POST activity to your server (Bearer token optional). Last sync:{' '}
            {getLastAuditSyncAt()
              ? new Date(getLastAuditSyncAt()!).toLocaleString()
              : 'never'}
          </p>
          <label className="field-stack govern-field">
            Sync URL
            <input
              className="input"
              value={syncUrl}
              onChange={(e) => setSyncUrl(e.target.value)}
              placeholder="https://your-server/audit"
            />
          </label>
          <label className="field-stack govern-field">
            Bearer token (optional)
            <input
              className="input"
              value={syncToken}
              onChange={(e) => setSyncToken(e.target.value)}
            />
          </label>
          <div className="govern-actions">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setAuditSyncUrl(syncUrl)
                setAuditSyncToken(syncToken)
                onStatus('Audit sync settings saved')
              }}
            >
              Save sync settings
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                void (async () => {
                  try {
                    setAuditSyncUrl(syncUrl)
                    setAuditSyncToken(syncToken)
                    const r = await syncAuditToServer()
                    onStatus(`Synced ${r.sent} audit event(s)`)
                  } catch (e) {
                    onStatus(e instanceof Error ? e.message : 'Sync failed')
                  }
                })()
              }}
            >
              Sync now
            </button>
          </div>

          <h4 className="govern-subhead">SSO (browser IdP)</h4>
          <p className="hint">
            Opens your OIDC authorize URL. Full token exchange needs your host /
            reverse proxy — this is the client kickoff.
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={sso.enabled}
              onChange={(e) => {
                const next = { ...sso, enabled: e.target.checked }
                setSso(next)
                saveSsoConfig(next)
              }}
            />
            Show SSO on login screen
          </label>
          <label className="field-stack govern-field">
            Authorize URL
            <input
              className="input"
              value={sso.authorizeUrl}
              onChange={(e) => setSso({ ...sso, authorizeUrl: e.target.value })}
              onBlur={() => saveSsoConfig(sso)}
            />
          </label>
          <label className="field-stack govern-field">
            Client ID
            <input
              className="input"
              value={sso.clientId}
              onChange={(e) => setSso({ ...sso, clientId: e.target.value })}
              onBlur={() => saveSsoConfig(sso)}
            />
          </label>

          <h4 className="govern-subhead">Automation rules</h4>
          <p className="hint">Optional rules for watch folder / API / manual.</p>
          {rules.map((r, i) => (
            <div key={r.id} className="rule-card">
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={r.enabled}
                  onChange={(e) => {
                    const next = [...rules]
                    next[i] = { ...r, enabled: e.target.checked }
                    saveRules(next)
                  }}
                />
                <input
                  className="input"
                  value={r.name}
                  onChange={(e) => {
                    const next = [...rules]
                    next[i] = { ...r, name: e.target.value }
                    saveRules(next)
                  }}
                />
              </label>
              <div className="add-row">
                <select
                  className="input"
                  value={r.trigger}
                  onChange={(e) => {
                    const next = [...rules]
                    next[i] = {
                      ...r,
                      trigger: e.target.value as AutomationRule['trigger'],
                    }
                    saveRules(next)
                  }}
                >
                  <option value="manual">When I run manually</option>
                  <option value="watch_drop">When a file drops</option>
                  <option value="erp_poll">When ERP data loads</option>
                  <option value="api_print">When Print API is used</option>
                </select>
                <select
                  className="input"
                  value={r.action}
                  onChange={(e) => {
                    const next = [...rules]
                    next[i] = {
                      ...r,
                      action: e.target.value as AutomationRule['action'],
                    }
                    saveRules(next)
                  }}
                >
                  <option value="print_tcp">Print over network</option>
                  <option value="download_zpl">Download ZPL</option>
                  <option value="log_only">Log only</option>
                </select>
              </div>
            </div>
          ))}
          <div className="govern-actions">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => saveRules([...rules, newRule()])}
            >
              + Add rule
            </button>
            <button
              type="button"
              className="btn btn-subtle"
              onClick={runManualRules}
            >
              Run manual rules
            </button>
          </div>

          <h4 className="govern-subhead">Retry queue</h4>
          <p className="hint">
            Waiting {stats.pending} · Failed {stats.failed} · Done {stats.done}
          </p>
          <div className="govern-actions">
            <button
              type="button"
              className="btn btn-outline"
              onClick={enqueueCurrent}
            >
              Add placeholder job
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void drainQueue()}
            >
              Retry failed jobs
            </button>
            <button
              type="button"
              className="btn btn-subtle"
              onClick={() => {
                clearDoneJobs()
                setQueue(loadQueue())
              }}
            >
              Clear finished
            </button>
          </div>
          <ul className="layer-list">
            {queue.slice(0, 12).map((j) => (
              <li key={j.id}>
                <span className="layer-kind">{j.status}</span>{' '}
                <span className="layer-label">
                  {j.labelName} · try {j.attempts}/{j.maxAttempts}
                  {j.lastError ? ` — ${j.lastError}` : ''}
                </span>
              </li>
            ))}
            {!queue.length && <li className="hint">Queue empty.</li>}
          </ul>
        </section>
      )}
    </div>
  )
}
