import { hasValidPlayApiKey, unauthorizedResponse } from '@/lib/play-auth'

/**
 * AniList GraphQL proxy for OtakuNaija Play.
 *
 * Why this exists: Play runs on Railway, whose shared outbound IPs are blocked
 * by AniList's Cloudflare front (every request comes back HTTP 403), while this
 * host reaches AniList normally. Play sends its AniList queries here instead of
 * straight to graphql.anilist.co.
 *
 * Rules:
 *
 *  - Only the shared play key (`x-play-api-key`, same secret the /api/play/*
 *    routes already use) may call it. No cookies, no sessions.
 *  - The body must be a GraphQL `{ query, variables }` object. Nothing else is
 *    forwarded, and the query is capped in size.
 *  - The upstream status and body are returned unchanged, so Play keeps its own
 *    429 / Retry-After handling and its own parsing.
 *  - A 60-per-minute window keeps the proxy inside AniList's 90/minute budget.
 *  - GET is a health check: it runs one trivial query and reports the upstream
 *    status, so a blocked host is visible without guessing.
 */

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const ANILIST_ENDPOINT = 'https://graphql.anilist.co'
const ANILIST_USER_AGENT = 'OtakuNaijaBot/1.0 (+https://otakunaija.name.ng)'
const REQUEST_TIMEOUT_MS = 15_000
const MAX_QUERY_CHARS = 20_000
const RATE_LIMIT = 60
const RATE_WINDOW_MS = 60_000
const HEALTH_QUERY = 'query { Media(id: 21, type: ANIME) { id title { romaji } } }'

let windowStartedAt = 0
let windowCount = 0

function throttled() {
  const now = Date.now()
  if (now - windowStartedAt >= RATE_WINDOW_MS) {
    windowStartedAt = now
    windowCount = 0
  }
  windowCount += 1
  return windowCount > RATE_LIMIT
}

async function forward(query: string, variables: Record<string, unknown>) {
  const startedAt = Date.now()
  const response = await fetch(ANILIST_ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      'user-agent': ANILIST_USER_AGENT,
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: 'no-store',
  })

  const body = await response.text()
  return { response, body, elapsedMs: Date.now() - startedAt }
}

function readQuery(payload: unknown): { query: string; variables: Record<string, unknown> } | null {
  if (typeof payload !== 'object' || payload === null) return null

  const record = payload as Record<string, unknown>
  const query = record.query
  if (typeof query !== 'string' || !query.trim() || query.length > MAX_QUERY_CHARS) return null

  const variables = record.variables
  if (variables === undefined || variables === null) return { query, variables: {} }
  if (typeof variables !== 'object' || Array.isArray(variables)) return null

  return { query, variables: variables as Record<string, unknown> }
}

export async function POST(request: Request) {
  if (!hasValidPlayApiKey(request)) return unauthorizedResponse()

  let payload: unknown
  try {
    payload = await request.json()
  } catch {
    return Response.json({ error: 'INVALID_BODY' }, { status: 400 })
  }

  const parsed = readQuery(payload)
  if (!parsed) return Response.json({ error: 'INVALID_QUERY' }, { status: 400 })

  if (throttled()) {
    return Response.json(
      { error: 'PROXY_RATE_LIMITED' },
      { status: 429, headers: { 'retry-after': '60' } },
    )
  }

  try {
    const { response, body } = await forward(parsed.query, parsed.variables)
    return new Response(body, {
      status: response.status,
      headers: {
        'content-type': response.headers.get('content-type') ?? 'application/json',
        'cache-control': 'no-store',
        'x-anilist-status': String(response.status),
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'AniList proxy failed'
    return Response.json({ error: 'ANILIST_UNREACHABLE', message }, { status: 502 })
  }
}

export async function GET(request: Request) {
  if (!hasValidPlayApiKey(request)) return unauthorizedResponse()

  try {
    const { response, body, elapsedMs } = await forward(HEALTH_QUERY, {})
    return Response.json({
      ok: response.ok,
      status: response.status,
      elapsedMs,
      snippet: body.replace(/\s+/g, ' ').trim().slice(0, 300),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'AniList proxy failed'
    return Response.json({ ok: false, error: 'ANILIST_UNREACHABLE', message }, { status: 502 })
  }
}
