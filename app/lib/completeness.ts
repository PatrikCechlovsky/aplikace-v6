type Contact = { email?: string | null; phone?: string | null; city?: string | null }

export function emailIssue(value?: string | null): string | null {
  const email = value?.trim()
  if (!email) return null
  return /^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(email) ? null : 'Neplatný formát e-mailu'
}

export function contactGaps(contact: Contact): string[] {
  const issues: string[] = []
  if (!contact.email?.trim()) issues.push('e-mail pro odesílání')
  else if (emailIssue(contact.email)) issues.push('platný e-mail')
  if (!contact.phone?.trim()) issues.push('telefon')
  if (!contact.city?.trim()) issues.push('město')
  return issues
}
