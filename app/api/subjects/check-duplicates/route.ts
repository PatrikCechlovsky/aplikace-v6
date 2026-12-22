// FILE: app/api/subjects/check-duplicates/route.ts
import { checkDuplicates, criteria } from '../../../lib/services/subjectDuplicates.server'

function reply(status: number, match = false) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store' })
  if (status === 429) headers.set('Retry-After', '60')
  // Zachování pole duplicates pro kontrolu délky bez identifikátorů a osobních polí.
  const data = status === 200 ? { duplicates: match ? [{ match: true }] : [] }
    : { error: status === 401 ? 'unauthorized' : status === 403 ? 'forbidden'
      : status === 429 ? 'rate_limit' : status === 503 ? 'unavailable' : 'invalid_request' }
  return Response.json(data, { status, headers })
}

export async function POST(request: Request) {
  const authorization = request.headers.get('authorization')
  if (!authorization || !/^Bearer [^\s,]{1,8192}$/.test(authorization)) return reply(401)
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) return reply(415)
  if (Number(request.headers.get('content-length')) > 4096) return reply(413)
  let input
  try {
    const reader = request.body?.getReader()
    if (!reader) return reply(400)
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let raw = ''
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 4096) {
        await reader.cancel()
        return reply(413)
      }
      raw += decoder.decode(value, { stream: true })
    }
    input = criteria(JSON.parse(raw + decoder.decode()))
    if (!input) return reply(400)
  } catch {
    return reply(400)
  }

  try {
    const result = await checkDuplicates(authorization, input)
    return typeof result === 'boolean' ? reply(200, result) : reply(result)
  } catch {
    return reply(503)
  }
}
