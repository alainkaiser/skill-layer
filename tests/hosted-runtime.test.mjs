import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequestHandler } from 'react-router'

const origin = 'http://127.0.0.1:5173'
process.env.SUPABASE_URL = 'https://project.supabase.co'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test_fixture'
process.env.SKILL_LAYER_ORIGIN = origin
const build = await import('../build/server/index.js')
const handle = createRequestHandler(build, 'production')
const blank = { version: 1, revision: 0, skills: [], collections: [] }
const user = {
  id: 'alice',
  aud: 'authenticated',
  role: 'authenticated',
  created_at: '2026-01-01T00:00:00Z',
  app_metadata: { provider: 'github' },
  user_metadata: { user_name: 'alice' },
}

function fixture({ shortFirstSession = false, expiredSessions = false } = {}) {
  const grants = []
  let document = null
  let currentUser = user
  let lastWrite
  let raceNextWrite = false
  let databaseDown = false
  const upstream = {
    authDown: false,
    deleted: false,
    revoked: false,
    badRefresh: false,
    exchangeFails: false,
    tableMissing: false,
    corrupt: false,
    unexpected4xx: false,
    refreshUnexpected4xx: false,
  }
  const authError = (status, code, message) =>
    Response.json(
      { code, error_code: code, msg: message, message },
      { status, headers: { 'x-supabase-api-version': '2024-01-01' } },
    )
  const cookies = new Map()
  const overlap = { holdUser: false, libraryArrived: null, userAnswered: 0 }
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    if (url.pathname === '/auth/v1/token') {
      const now = Math.floor(Date.now() / 1000)
      grants.push(url.searchParams.get('grant_type'))
      if (upstream.authDown)
        return authError(500, 'unexpected_failure', 'Auth is down')
      if (
        upstream.exchangeFails &&
        url.searchParams.get('grant_type') === 'pkce'
      )
        return authError(400, 'flow_state_not_found', 'Flow state not found')
      if (
        upstream.badRefresh &&
        url.searchParams.get('grant_type') === 'refresh_token'
      )
        return authError(
          400,
          'refresh_token_not_found',
          'Invalid Refresh Token: Refresh Token Not Found',
        )
      if (
        upstream.refreshUnexpected4xx &&
        url.searchParams.get('grant_type') === 'refresh_token'
      )
        return authError(400, 'validation_failed', 'Unexpected request shape')
      const lifetime = expiredSessions
        ? -60
        : shortFirstSession && grants.length === 1
          ? 1
          : 3600
      const token = [
        Buffer.from('{}').toString('base64url'),
        Buffer.from(
          JSON.stringify({ sub: 'alice', exp: now + lifetime, iat: now }),
        ).toString('base64url'),
        'signature',
      ].join('.')
      return Response.json({
        access_token: token,
        refresh_token: `fixture-refresh-${grants.length}`,
        token_type: 'bearer',
        expires_in: lifetime,
        expires_at: now + lifetime,
        user: currentUser,
      })
    }
    if (url.pathname === '/auth/v1/user') {
      if (overlap.holdUser)
        await Promise.race([
          overlap.libraryArrived.promise,
          new Promise((resolve) => setTimeout(resolve, 500)),
        ])
      overlap.userAnswered += 1
      if (upstream.authDown)
        return authError(500, 'unexpected_failure', 'Auth is down')
      if (upstream.deleted)
        return authError(
          403,
          'user_not_found',
          'User from sub claim in JWT does not exist',
        )
      if (upstream.revoked)
        return authError(
          403,
          'session_not_found',
          'Session from session_id claim in JWT does not exist',
        )
      if (upstream.unexpected4xx)
        return authError(400, 'validation_failed', 'Unexpected request shape')
      return Response.json(currentUser)
    }
    if (url.pathname === '/auth/v1/logout')
      return upstream.authDown
        ? authError(500, 'unexpected_failure', 'Auth is down')
        : new Response(null, { status: 204 })
    if (url.pathname === '/rest/v1/libraries') {
      overlap.libraryArrived?.resolve(overlap.userAnswered)
      if (upstream.tableMissing)
        return Response.json(
          {
            code: 'PGRST205',
            message:
              "Could not find the table 'public.libraries' in the schema cache",
          },
          { status: 404 },
        )
      if (upstream.corrupt)
        return Response.json([{ owner_id: 'alice', document: { version: 2 } }])
      return databaseDown
        ? Response.json({ message: 'database unavailable' }, { status: 503 })
        : Response.json(document ? [{ owner_id: 'alice', document }] : [])
    }
    if (url.pathname === '/rest/v1/rpc/save_library') {
      lastWrite = await request.json()
      if (raceNextWrite) {
        document = { ...document, revision: document.revision + 1 }
        raceNextWrite = false
      }
      if (lastWrite.p_expected_revision !== (document?.revision ?? 0))
        return Response.json(
          {
            code: 'P0001',
            message:
              'Library changed in another session. Reload before trying again.',
          },
          { status: 400 },
        )
      if (!lastWrite.p_noop)
        document = {
          ...lastWrite.p_document,
          revision: lastWrite.p_expected_revision + 1,
        }
      return Response.json(document ?? blank)
    }
    throw new Error(`Unexpected upstream endpoint ${url.pathname}`)
  }
  async function request(
    path,
    { method = 'GET', body, form, account, sameOrigin = true } = {},
  ) {
    const headers = new Headers({
      Cookie: [...cookies]
        .map(([name, value]) => `${name}=${value}`)
        .join('; '),
    })
    if (sameOrigin) headers.set('Origin', origin)
    if (account) headers.set('X-Skill-Layer-Account', account)
    if (body !== undefined) headers.set('Content-Type', 'application/json')
    if (form !== undefined)
      headers.set('Content-Type', 'application/x-www-form-urlencoded')
    const response = await handle(
      new Request(`${origin}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        ...(form === undefined ? {} : { body: new URLSearchParams(form) }),
      }),
    )
    for (const value of response.headers.getSetCookie()) {
      const [name, ...rest] = value.split(';')[0].split('=')
      if (/Max-Age=0(?:;|$)/i.test(value)) cookies.delete(name)
      else cookies.set(name, rest.join('='))
    }
    return response
  }
  return {
    request,
    switchTo: (next) => {
      currentUser = next
    },
    race: () => {
      raceNextWrite = true
    },
    databaseDown: () => {
      databaseDown = true
    },
    restore: () => {
      globalThis.fetch = originalFetch
    },
    upstream,
    holdUserUntilLibraryRead: () => {
      overlap.holdUser = true
      overlap.libraryArrived = Promise.withResolvers()
      overlap.userAnswered = 0
      return overlap.libraryArrived.promise
    },
    hasSession: () =>
      [...cookies.keys()].some(
        (name) => /auth-token/.test(name) && !/code-verifier/.test(name),
      ),
    sessionCookie: () =>
      [...cookies]
        .filter(
          ([name]) => /auth-token/.test(name) && !/code-verifier/.test(name),
        )
        .map(([name, value]) => `${name}=${value}`)
        .join(';'),
    grants,
    get lastWrite() {
      return lastWrite
    },
  }
}

test('SDK cookies and protected library actions bind requests to the verified account', async () => {
  const f = fixture()
  try {
    assert.equal(
      (
        await f.request('/api/library', {
          method: 'PUT',
          account: 'alice',
          body: blank,
        })
      ).status,
      401,
    )
    assert.equal(
      (await f.request('/auth/login', { method: 'POST', sameOrigin: false }))
        .status,
      403,
    )
    const login = await f.request('/auth/login', { method: 'POST' })
    assert.equal(login.status, 303)
    assert.ok(
      login.headers
        .getSetCookie()
        .some(
          (cookie) =>
            cookie.includes('code-verifier') && /; HttpOnly/i.test(cookie),
        ),
    )
    const callback = await f.request('/auth/callback?code=fixture-code')
    assert.equal(callback.status, 303)
    assert.ok(
      callback.headers
        .getSetCookie()
        .some(
          (cookie) =>
            cookie.includes('auth-token') && /; HttpOnly/i.test(cookie),
        ),
    )
    assert.match(callback.headers.get('cache-control'), /no-store/)
    const saved = await f.request('/api/library', {
      method: 'PUT',
      account: 'alice',
      body: blank,
    })
    assert.equal(saved.status, 200)
    assert.equal((await saved.json()).revision, 1)
    assert.equal(f.lastWrite.p_expected_owner, 'alice')
    const stale = await f.request('/api/library', {
      method: 'PUT',
      account: 'alice',
      body: blank,
    })
    assert.equal(stale.status, 409)
    f.switchTo({ ...user, id: 'bob' })
    assert.equal(
      (
        await f.request('/api/library', {
          method: 'PUT',
          account: 'alice',
          body: blank,
        })
      ).status,
      401,
    )
    assert.equal((await f.request('/api/session?account=alice')).status, 401)
  } finally {
    f.restore()
  }
})

test('idempotent import still performs atomic revision check and database failures remain visible', async () => {
  const f = fixture()
  try {
    await f.request('/auth/login', { method: 'POST' })
    await f.request('/auth/callback?code=fixture-code')
    const initial = {
      ...blank,
      collections: [{ id: 'existing', name: 'Favorites' }],
    }
    assert.equal(
      (
        await f.request('/api/library', {
          method: 'PUT',
          account: 'alice',
          body: initial,
        })
      ).status,
      200,
    )
    const imported = await f.request('/api/import', {
      method: 'POST',
      account: 'alice',
      body: {
        revision: 1,
        collection: { skillLayerCollection: 1, name: 'Favorites', skills: [] },
      },
    })
    assert.equal(imported.status, 200)
    assert.equal((await imported.json()).library.revision, 1)
    assert.equal(f.lastWrite.p_noop, true)
    f.race()
    const stale = await f.request('/api/import', {
      method: 'POST',
      account: 'alice',
      body: {
        revision: 1,
        collection: { skillLayerCollection: 1, name: 'Favorites', skills: [] },
      },
    })
    assert.equal(stale.status, 409)
    const restore = await f.request('/api/library', {
      method: 'PUT',
      account: 'alice',
      body: { ...blank, revision: 1 },
    })
    assert.equal(restore.status, 409)
    f.databaseDown()
    const unavailable = await f.request('/api/import', {
      method: 'POST',
      account: 'alice',
      body: {
        revision: 2,
        collection: { skillLayerCollection: 1, name: 'Favorites', skills: [] },
      },
    })
    assert.equal(unavailable.status, 503)
    assert.match((await unavailable.json()).error, /could not be read/)
  } finally {
    f.restore()
  }
})

test('near-limit export can be restored using the same byte limit', async () => {
  const f = fixture()
  try {
    await f.request('/auth/login', { method: 'POST' })
    await f.request('/auth/callback?code=fixture-code')
    const skills = Array.from({ length: 1000 }, (_, index) => ({
      id: String(index),
      name: 'n',
      title: 't',
      description: 'x'.repeat(950),
      source: 's',
      collections: [],
    }))
    const original = { ...blank, skills }
    assert.ok(Buffer.byteLength(`${JSON.stringify(original)}\n`) <= 1_048_576)
    assert.ok(
      Buffer.byteLength(`${JSON.stringify(original, null, 2)}\n`) > 1_048_576,
    )
    const save = await f.request('/api/library', {
      method: 'PUT',
      account: 'alice',
      body: original,
    })
    assert.equal(save.status, 200)
    const exported = await f.request('/api/export?account=alice')
    assert.equal(exported.status, 200)
    const text = await exported.text()
    assert.ok(Buffer.byteLength(text) <= 1_048_576)
    assert.ok(Buffer.byteLength(text) > 1_000_000)
    const restore = await f.request('/api/library', {
      method: 'PUT',
      account: 'alice',
      body: JSON.parse(text),
    })
    assert.equal(restore.status, 200)
    assert.equal((await restore.json()).skills.length, skills.length)
  } finally {
    f.restore()
  }
})

test('SDK refresh propagates its replacement session cookie', async () => {
  const f = fixture({ shortFirstSession: true })
  try {
    await f.request('/auth/login', { method: 'POST' })
    const callback = await f.request('/auth/callback?code=fixture-code')
    assert.equal(callback.status, 303)
    const session = await f.request('/api/session?account=alice')
    assert.equal(session.status, 200)
    assert.ok(f.grants.includes('refresh_token'))
    assert.ok(
      [
        ...callback.headers.getSetCookie(),
        ...session.headers.getSetCookie(),
      ].some((cookie) => cookie.includes('auth-token')),
    )
    assert.match(session.headers.get('cache-control'), /no-store/)
  } finally {
    f.restore()
  }
})

test('sign-out rejects a stale account and clears the matching session', async () => {
  const f = fixture()
  try {
    await f.request('/auth/login', { method: 'POST' })
    await f.request('/auth/callback?code=fixture-code')
    const stale = await f.request('/auth/logout', {
      method: 'POST',
      form: { account: 'bob' },
    })
    assert.equal(stale.status, 303)
    assert.equal(stale.headers.get('location'), '/')
    assert.equal(f.hasSession(), true)
    assert.equal((await f.request('/api/session?account=alice')).status, 200)
    const unbound = await f.request('/auth/logout', {
      method: 'POST',
      form: {},
    })
    assert.equal(unbound.status, 303)
    assert.equal(unbound.headers.get('location'), '/')
    assert.equal(f.hasSession(), true)
    assert.equal((await f.request('/api/session?account=alice')).status, 200)
    const logout = await f.request('/auth/logout', {
      method: 'POST',
      form: { account: 'alice' },
    })
    assert.equal(logout.status, 303)
    assert.equal(logout.headers.get('location'), '/')
    assert.match(logout.headers.get('cache-control'), /no-store/)
    assert.ok(
      logout.headers
        .getSetCookie()
        .some((cookie) => /auth-token=.*Max-Age=0/.test(cookie)),
    )
    assert.equal((await f.request('/api/session?account=alice')).status, 401)
    assert.equal(
      (
        await f.request('/api/library', {
          method: 'PUT',
          account: 'alice',
          body: blank,
        })
      ).status,
      401,
    )
  } finally {
    f.restore()
  }
})

async function visibleText(response) {
  return (await response.text()).replace(/<!--.*?-->/g, '')
}

async function signedIn(f) {
  await f.request('/auth/login', { method: 'POST' })
  assert.equal(
    (await f.request('/auth/callback?code=fixture-code')).status,
    303,
  )
}

test('a signed-in user whose library cannot be read keeps retry and a working sign-out', async () => {
  const f = fixture()
  try {
    await signedIn(f)
    f.upstream.tableMissing = true
    const page = await f.request('/')
    const html = await page.text()
    assert.equal(page.status, 503)
    assert.match(html, /Try again/)
    assert.match(html, /Sign out/)
    assert.doesNotMatch(html, /Something went wrong/)
    assert.doesNotMatch(html, /Continue with GitHub/)
    const logout = await f.request('/auth/logout', {
      method: 'POST',
      form: { account: 'alice' },
    })
    assert.equal(logout.status, 303)
    assert.equal(logout.headers.get('location'), '/')
    assert.equal(f.hasSession(), false)
  } finally {
    f.restore()
  }
})

test('a corrupted stored document is reported as unreadable, not as a server crash, and keeps sign-out', async () => {
  const f = fixture()
  try {
    await signedIn(f)
    f.upstream.corrupt = true
    const page = await f.request('/')
    const html = await page.text()
    assert.ok(page.status >= 500, `status ${page.status}`)
    assert.doesNotMatch(html, /Unexpected Server Error/)
    assert.doesNotMatch(html, /Something went wrong/)
    assert.match(html, /Sign out/)
    assert.doesNotMatch(html, /Start your skill library/)
  } finally {
    f.restore()
  }
})

test('an auth outage keeps retry and a device sign-out that clears the local session', async () => {
  const f = fixture()
  try {
    await signedIn(f)
    f.upstream.authDown = true
    const page = await f.request('/')
    const html = await page.text()
    assert.equal(page.status, 503)
    assert.match(html, /Try again/)
    assert.match(html, /Sign out/)
    assert.doesNotMatch(html, /Something went wrong/)
    const logout = await f.request('/auth/logout', { method: 'POST', form: {} })
    assert.equal(logout.status, 303)
    const location = logout.headers.get('location')
    assert.match(location, /^\/(\?|$)/)
    assert.equal(f.hasSession(), false)
    f.upstream.authDown = false
    const landing = await f.request(location)
    const landingHtml = await landing.text()
    assert.equal(landing.status, 200)
    assert.match(landingHtml, /Continue with GitHub/)
    assert.match(landingHtml, /signed out on this device/i)
  } finally {
    f.restore()
  }
})

test('a deleted user lands on the sign-in page with the stale session cleared', async () => {
  const f = fixture()
  try {
    await signedIn(f)
    f.upstream.deleted = true
    const page = await f.request('/')
    assert.equal(page.status, 200)
    assert.match(await page.text(), /Continue with GitHub/)
    assert.equal(f.hasSession(), false)
  } finally {
    f.restore()
  }
})

test('an expired session with an invalid refresh token shows the sign-in page at once', async () => {
  const f = fixture({ expiredSessions: true })
  try {
    await signedIn(f)
    assert.equal(f.hasSession(), true)
    const grantsBefore = f.grants.length
    f.upstream.badRefresh = true
    const page = await f.request('/')
    assert.deepEqual(f.grants.slice(grantsBefore), ['refresh_token'])
    assert.equal(page.status, 200)
    assert.match(await page.text(), /Continue with GitHub/)
    assert.equal(f.hasSession(), false)
  } finally {
    f.restore()
  }
})

test('a cancelled or failed GitHub sign-in returns to the landing page with a notice and no provider text', async () => {
  const f = fixture()
  try {
    await f.request('/auth/login', { method: 'POST' })
    const denied = await f.request(
      '/auth/callback?error=access_denied&error_description=provider-secret-text',
    )
    assert.equal(denied.status, 303)
    const location = denied.headers.get('location')
    assert.ok(location.startsWith('/'), location)
    const landing = await f.request(location)
    const html = await landing.text()
    assert.equal(landing.status, 200)
    assert.match(html, /Continue with GitHub/)
    assert.match(html, /sign-in (was not|could not be) completed/i)
    assert.doesNotMatch(html, /provider-secret-text/)
    assert.equal((await f.request('/auth/callback')).status, 303)
    f.upstream.exchangeFails = true
    const failed = await f.request('/auth/callback?code=fixture-code')
    assert.equal(failed.status, 303)
    assert.equal(failed.headers.get('location'), location)
    assert.equal(f.hasSession(), false)
  } finally {
    f.restore()
  }
})

test('signing out after the session already ended is idempotent', async () => {
  const f = fixture()
  try {
    await signedIn(f)
    f.upstream.revoked = true
    const ended = await f.request('/auth/logout', {
      method: 'POST',
      form: { account: 'alice' },
    })
    assert.equal(ended.status, 303)
    assert.equal(ended.headers.get('location'), '/')
    assert.equal(f.hasSession(), false)
    const again = await f.request('/auth/logout', {
      method: 'POST',
      form: { account: 'alice' },
    })
    assert.equal(again.status, 303)
    assert.equal(again.headers.get('location'), '/')
  } finally {
    f.restore()
  }
})

test('GET on sign-in or sign-out redirects home without signing out, and unknown auth operations are not found', async () => {
  const f = fixture()
  try {
    await signedIn(f)
    for (const operation of ['login', 'logout'])
      for (const sameOrigin of [true, false]) {
        const response = await f.request(`/auth/${operation}`, { sameOrigin })
        assert.equal(response.status, 303, `${operation} ${sameOrigin}`)
        assert.equal(response.headers.get('location'), '/', operation)
      }
    assert.equal(f.hasSession(), true)
    assert.equal((await f.request('/auth/unknown')).status, 404)
  } finally {
    f.restore()
  }
})

test('an unexpected auth 4xx stays visible and preserves the session', async () => {
  const f = fixture()
  try {
    await signedIn(f)
    f.upstream.unexpected4xx = true
    const page = await f.request('/')
    const html = await page.text()
    assert.equal(page.status, 503)
    assert.match(html, /Try again/)
    assert.match(html, /Sign out/)
    assert.doesNotMatch(html, /Continue with GitHub/)
    assert.equal(f.hasSession(), true)
    f.upstream.unexpected4xx = false
    const recovered = await f.request('/')
    assert.equal(recovered.status, 200)
    assert.match(await visibleText(recovered), /Signed in as alice/)
  } finally {
    f.restore()
  }
})

test('a sign-in whose verification fails after the code exchange lands on home recovery without data access', async () => {
  const f = fixture()
  try {
    await f.request('/auth/login', { method: 'POST' })
    f.upstream.unexpected4xx = true
    const callback = await f.request('/auth/callback?code=fixture-code')
    assert.equal(callback.status, 303)
    assert.equal(callback.headers.get('location'), '/')
    const recovery = await f.request('/')
    const html = await visibleText(recovery)
    assert.equal(recovery.status, 503)
    assert.match(html, /Try again/)
    assert.match(html, /Sign out/)
    assert.doesNotMatch(html, /Start your skill library|Signed in as/)
    assert.equal(f.hasSession(), true)
    f.upstream.unexpected4xx = false
    const ready = await f.request('/')
    assert.equal(ready.status, 200)
    assert.match(await visibleText(ready), /Signed in as alice/)
  } finally {
    f.restore()
  }
})

test('an unknown or inherited notice key renders the plain landing page', async () => {
  const f = fixture()
  try {
    for (const key of ['__proto__', 'constructor', 'toString', 'nope']) {
      const landing = await f.request(`/?notice=${key}`)
      const html = await visibleText(landing)
      assert.equal(landing.status, 200, key)
      assert.match(html, /Continue with GitHub/)
      assert.doesNotMatch(html, /role="status"/)
      assert.doesNotMatch(html, /Something went wrong|\[object Object\]/)
    }
  } finally {
    f.restore()
  }
})

test('an unclassified refresh failure stays visible and keeps the stored session for recovery', async () => {
  const f = fixture({ expiredSessions: true })
  try {
    await signedIn(f)
    const cookieBefore = f.sessionCookie()
    const grantsBefore = f.grants.length
    f.upstream.refreshUnexpected4xx = true
    const page = await f.request('/')
    const html = await visibleText(page)
    assert.deepEqual(f.grants.slice(grantsBefore), ['refresh_token'])
    assert.equal(page.status, 503)
    assert.match(html, /Try again/)
    assert.match(html, /Sign out/)
    assert.equal(f.hasSession(), true)
    assert.equal(f.sessionCookie(), cookieBefore)
    f.upstream.refreshUnexpected4xx = false
    const recovered = await f.request('/')
    assert.equal(recovered.status, 200)
    assert.match(await visibleText(recovered), /Signed in as alice/)
  } finally {
    f.restore()
  }
})

test('a rotated session is kept when verification fails right after a successful refresh', async () => {
  const f = fixture({ expiredSessions: true })
  try {
    await signedIn(f)
    const cookieBefore = f.sessionCookie()
    const grantsBefore = f.grants.length
    f.upstream.unexpected4xx = true
    const page = await f.request('/')
    assert.deepEqual(f.grants.slice(grantsBefore), ['refresh_token'])
    assert.equal(page.status, 503)
    assert.equal(f.hasSession(), true)
    assert.notEqual(f.sessionCookie(), cookieBefore)
    f.upstream.unexpected4xx = false
    const recovered = await f.request('/')
    assert.equal(recovered.status, 200)
    assert.match(await visibleText(recovered), /Signed in as alice/)
  } finally {
    f.restore()
  }
})

test('an explicit local sign-out still clears a session that an unclassified refresh failure kept', async () => {
  const f = fixture({ expiredSessions: true })
  try {
    await signedIn(f)
    f.upstream.refreshUnexpected4xx = true
    const page = await f.request('/')
    assert.equal(page.status, 503)
    assert.equal(f.hasSession(), true)
    const logout = await f.request('/auth/logout', {
      method: 'POST',
      form: {},
    })
    assert.equal(logout.status, 303)
    assert.match(logout.headers.get('location'), /^\/(\?|$)/)
    assert.equal(f.hasSession(), false)
    const landing = await f.request('/')
    assert.equal(landing.status, 200)
    assert.match(await landing.text(), /Continue with GitHub/)
    f.upstream.refreshUnexpected4xx = false
    const still = await f.request('/')
    assert.equal(still.status, 200)
    assert.match(await still.text(), /Continue with GitHub/)
  } finally {
    f.restore()
  }
})

test('the signed-in page reads the library while the session is still being verified', async () => {
  const f = fixture()
  try {
    await signedIn(f)
    const answeredBeforeLibraryRead = f.holdUserUntilLibraryRead()
    const page = await f.request('/')
    assert.equal(await answeredBeforeLibraryRead, 0)
    assert.equal(page.status, 200)
    assert.match(await visibleText(page), /Signed in as alice/)
  } finally {
    f.restore()
  }
})

test('the signed-in page never shows a stored library that belongs to another account', async () => {
  const f = fixture()
  try {
    await signedIn(f)
    const saved = await f.request('/api/library', {
      method: 'PUT',
      account: 'alice',
      body: { ...blank, collections: [{ id: 'favorites', name: 'Favorites' }] },
    })
    assert.equal(saved.status, 200)
    assert.match(await visibleText(await f.request('/')), /Favorites/)
    f.switchTo({ ...user, id: 'bob', user_metadata: { user_name: 'bob' } })
    const page = await f.request('/')
    const html = await visibleText(page)
    assert.equal(page.status, 401)
    assert.doesNotMatch(html, /Favorites/)
    assert.match(html, /Signed in as bob/)
  } finally {
    f.restore()
  }
})

test('pages, including not-found pages, carry a per-request nonce policy that covers every script', async () => {
  const f = fixture()
  try {
    const nonces = []
    for (const path of ['/', '/nope']) {
      const response = await f.request(path)
      const policy = response.headers.get('Content-Security-Policy') ?? ''
      const nonce = /'nonce-([^']+)'/.exec(policy)?.[1]
      assert.ok(nonce, path)
      nonces.push(nonce)
      assert.match(
        policy,
        /form-action 'self' https:\/\/project\.supabase\.co https:\/\/github\.com/,
      )
      assert.match(policy, /frame-ancestors 'none'/)
      assert.equal(response.headers.get('X-Frame-Options'), 'DENY', path)
      const scripts = [
        ...(await response.text()).matchAll(/<script\b[^>]*>/g),
      ].map(([tag]) => tag)
      assert.ok(scripts.length > 0, path)
      for (const tag of scripts)
        assert.ok(tag.includes(`nonce="${nonce}"`), tag)
    }
    assert.notEqual(nonces[0], nonces[1])
  } finally {
    f.restore()
  }
})
