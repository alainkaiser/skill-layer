import {
  createServerClient,
  parseCookieHeader,
  serializeCookieHeader,
} from '@supabase/ssr'
import {
  isAuthApiError,
  isAuthSessionMissingError,
} from '@supabase/supabase-js'
import { createContext, type MiddlewareFunction } from 'react-router'

const endedSessionCodes = new Set([
  'bad_jwt',
  'refresh_token_already_used',
  'refresh_token_not_found',
  'session_expired',
  'session_not_found',
  'user_banned',
  'user_not_found',
])

function configuration() {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_PUBLISHABLE_KEY
  const origin =
    process.env.SKILL_LAYER_ORIGIN ??
    (process.env.NODE_ENV === 'production'
      ? undefined
      : 'http://127.0.0.1:5173')
  if (!url || !key || !origin)
    throw new Error(
      'SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, and SKILL_LAYER_ORIGIN are required.',
    )
  if (
    new URL(url).origin !== url ||
    !url.startsWith('https://') ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)
  )
    throw new Error('Invalid Supabase public configuration.')
  const parsed = new URL(origin)
  if (
    parsed.origin !== origin ||
    (parsed.protocol !== 'https:' && origin !== 'http://127.0.0.1:5173')
  )
    throw new Error(
      'SKILL_LAYER_ORIGIN must be the trusted application origin.',
    )
  return { url, key, origin }
}

// Sign-in posts to /auth/login, which redirects to Supabase and then GitHub;
// browsers apply form-action to every redirect of a form submission.
export function contentSecurityPolicy(nonce: string) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    `form-action 'self' ${configuration().url} https://github.com`,
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "object-src 'none'",
  ].join('; ')
}

function requestScope(request: Request) {
  const { url, key, origin } = configuration()
  const cookies = new Map(
    parseCookieHeader(request.headers.get('Cookie') ?? '').map(
      ({ name, value }) => [name, value],
    ),
  )
  const outgoing = new Map<string, { header: string; removal: boolean }>()
  const cacheHeaders = new Headers()
  const client = createServerClient(url, key, {
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          signal: init?.signal
            ? AbortSignal.any([init.signal, AbortSignal.timeout(15000)])
            : AbortSignal.timeout(15000),
        }),
    },
    cookieOptions: {
      httpOnly: true,
      sameSite: 'lax',
      secure: origin.startsWith('https:'),
    },
    cookies: {
      getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
      setAll: (values, headers) => {
        for (const { name, value, options } of values) {
          cookies.set(name, value)
          outgoing.set(name, {
            header: serializeCookieHeader(name, value, options),
            removal: options?.maxAge === 0,
          })
        }
        for (const [name, value] of Object.entries(headers ?? {}))
          cacheHeaders.set(name, value)
      },
    },
  })
  let verified: ReturnType<typeof currentUser> | undefined
  async function currentUser() {
    const { data, error } = await client.auth.getUser()
    if (!error) return data.user
    if (isAuthSessionMissingError(error)) return null
    if (isAuthApiError(error) && endedSessionCodes.has(error.code ?? '')) {
      await client.auth.signOut({ scope: 'local' })
      return null
    }
    if (![...outgoing.values()].some((cookie) => !cookie.removal))
      outgoing.clear()
    throw new Response('The sign-in service could not be reached.', {
      status: 503,
    })
  }
  return {
    client,
    origin,
    hasSessionCookie: [...cookies.keys()].some((name) =>
      /^sb-.+-auth-token(?:\.\d+)?$/.test(name),
    ),
    outgoing,
    cacheHeaders,
    currentUser: () => (verified ??= currentUser()),
  }
}

type Scope = ReturnType<typeof requestScope>
export const authContext = createContext<Scope>()
export const authMiddleware: MiddlewareFunction<Response> = async (
  { request, context },
  next,
) => {
  const scope = requestScope(request)
  context.set(authContext, scope)
  let response: Response
  try {
    if (new URL(request.url).origin !== scope.origin)
      throw new Response('Invalid application origin.', { status: 400 })
    if (
      !['GET', 'HEAD'].includes(request.method) &&
      request.headers.get('Origin') !== scope.origin
    )
      throw new Response('Same-origin action required.', { status: 403 })
    response = await next()
  } catch (error) {
    response =
      error instanceof Response
        ? error
        : new Response('The server could not complete this request.', {
            status: 500,
          })
  }
  const headers = new Headers(response.headers)
  for (const [name, value] of scope.cacheHeaders) headers.set(name, value)
  headers.set('Cache-Control', 'private, no-store')
  headers.set('Vary', 'Cookie')
  headers.set('Referrer-Policy', 'same-origin')
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('X-Frame-Options', 'DENY')
  for (const cookie of scope.outgoing.values())
    headers.append('Set-Cookie', cookie.header)
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

export async function requireAccount(scope: Scope, expected?: string) {
  const user = await scope.currentUser()
  if (!user || (expected !== undefined && user.id !== expected))
    throw new Response(
      'Your account changed or your session ended. Sign in again.',
      { status: 401 },
    )
  return user
}
