// FILE: app/lib/logger.ts
// PURPOSE: Centralized logging utility - replaces console.log/error/warn

const isDevelopment = process.env.NODE_ENV === 'development'

interface Logger {
  log: (...args: any[]) => void
  warn: (...args: any[]) => void
  error: (...args: any[]) => void
  debug: (...args: any[]) => void
}

// Volající mohou předat chybu, token nebo celý formulář. Zapisovat pouze pevné kódy.
function createLogger(_prefix = ''): Logger {
  return {
    log: () => {},
    debug: () => {},
    warn: () => { if (isDevelopment) console.warn('APP_WARNING') },
    error: () => { console.error('APP_ERROR') },
  }
}

export const logger = createLogger()
export default createLogger
