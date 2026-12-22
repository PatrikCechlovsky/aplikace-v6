// FILE: app/lib/formHistory.ts
// SEC-07: návrhy zůstávají jen v paměti aktuální relace. Starý sdílený
// localStorage se nečte, neimportuje ani nemaže.
const values = new Map<string, string[]>()
let account: string | null = null

export function setHistoryAccount(userId: string | null) {
  if (account !== userId) values.clear()
  account = userId
}

export function loadFieldHistory(fieldId: string): string[] {
  return account ? [...(values.get(fieldId) ?? [])] : []
}

export function saveFieldHistory(fieldId: string, value: string): void {
  const trimmed = value?.trim()
  if (!account || !trimmed || /password|heslo|token|secret/i.test(fieldId)) return
  const older = loadFieldHistory(fieldId).filter(item => item !== trimmed)
  values.set(fieldId, [trimmed, ...older].slice(0, 5))
}

export function clearFieldHistory(fieldId: string): void {
  values.delete(fieldId)
}

export function clearAllFormHistory(): void {
  values.clear()
}
