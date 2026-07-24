/** Process automation builder — rules that fire on triggers (local config). */

export type AutomationTrigger =
  | 'watch_drop'
  | 'manual'
  | 'erp_poll'
  | 'api_print'

export type AutomationAction =
  | 'print_tcp'
  | 'download_zpl'
  | 'log_only'

export type AutomationRule = {
  id: string
  name: string
  enabled: boolean
  trigger: AutomationTrigger
  action: AutomationAction
  /** Optional filter: field must equal value (empty = all). */
  whenField?: string
  whenValue?: string
  printerHost?: string
  printerPort?: number
  note?: string
}

const KEY = 'ramko-track-automation-rules-v1'

export function loadAutomationRules(): AutomationRule[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaultRules()
    const parsed = JSON.parse(raw) as AutomationRule[]
    return Array.isArray(parsed) ? parsed : defaultRules()
  } catch {
    return defaultRules()
  }
}

function defaultRules(): AutomationRule[] {
  return [
    {
      id: 'rule_watch_print',
      name: 'Watch folder → TCP print',
      enabled: false,
      trigger: 'watch_drop',
      action: 'print_tcp',
      printerHost: '192.168.1.50',
      printerPort: 9100,
      note: 'Enable after testing with your printer IP',
    },
  ]
}

export function saveAutomationRules(rules: AutomationRule[]) {
  localStorage.setItem(KEY, JSON.stringify(rules))
}

export function matchingRules(
  trigger: AutomationTrigger,
  row?: Record<string, string>,
): AutomationRule[] {
  return loadAutomationRules().filter((r) => {
    if (!r.enabled || r.trigger !== trigger) return false
    if (!r.whenField) return true
    if (!row) return true
    return (row[r.whenField] ?? '') === (r.whenValue ?? '')
  })
}

export function newRule(): AutomationRule {
  return {
    id: `rule_${Date.now().toString(36)}`,
    name: 'New rule',
    enabled: true,
    trigger: 'manual',
    action: 'download_zpl',
    printerHost: '192.168.1.50',
    printerPort: 9100,
  }
}
