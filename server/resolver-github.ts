import { ResolveError } from '../shared/resolver-error.js'

export const limits = {
  timeoutMs: 20_000,
  requestTimeoutMs: 8_000,
  requests: 103,
  apiRequests: 8,
  totalBytes: 8 * 1024 * 1024,
  treeBytes: 4 * 1024 * 1024,
  skillBytes: 256 * 1024,
  frontmatterBytes: 32 * 1024,
  treeEntries: 20_000,
  skills: 100,
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/')
}

function waitWithSignal<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    signal.addEventListener('abort', abort, { once: true })
    promise
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort))
  })
}

export function githubReader(
  fetcher: typeof fetch,
  signal: AbortSignal,
  token?: string,
) {
  let requests = 0
  let apiRequests = 0
  let totalBytes = 0

  async function text(
    url: string,
    maxBytes: number,
    accept?: string,
  ): Promise<string> {
    const parsed = new URL(url)
    if (
      parsed.protocol !== 'https:' ||
      !['api.github.com', 'raw.githubusercontent.com'].includes(
        parsed.hostname,
      ) ||
      parsed.port ||
      parsed.username ||
      parsed.password
    )
      throw new ResolveError(
        'The resolver blocked a non-GitHub network destination.',
        502,
      )
    requests += 1
    if (requests > limits.requests)
      throw new ResolveError(
        'Discovery exceeded its request limit. Use a link to a specific skill directory.',
        422,
      )
    if (parsed.hostname === 'api.github.com') apiRequests += 1
    if (apiRequests > limits.apiRequests)
      throw new ResolveError(
        'Discovery exceeded its GitHub API limit. For a branch name with slashes, use owner/repo/path#branch.',
        422,
      )
    const requestSignal = AbortSignal.any([
      signal,
      AbortSignal.timeout(limits.requestTimeoutMs),
    ])
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    try {
      requestSignal.throwIfAborted()
      const response = await waitWithSignal(
        fetcher(url, {
          method: 'GET',
          redirect: 'manual',
          credentials: 'omit',
          headers: {
            Accept:
              accept ??
              (parsed.hostname === 'api.github.com'
                ? 'application/vnd.github+json'
                : 'text/plain'),
            'User-Agent': 'skill-layer',
            ...(token && parsed.hostname === 'api.github.com'
              ? { Authorization: `Bearer ${token}` }
              : {}),
          },
          signal: requestSignal,
        }),
        requestSignal,
      )
      if (!response.ok) {
        void response.body?.cancel().catch(() => {})
        if (
          response.status === 429 ||
          (response.status === 403 &&
            (response.headers.get('x-ratelimit-remaining') === '0' ||
              response.headers.has('retry-after')))
        ) {
          throw new ResolveError(
            'GitHub rate limit reached. Retry after the limit resets.',
            429,
          )
        }
        if (response.status === 404)
          throw new ResolveError(
            'GitHub could not find this public repository, ref, or file. Check the link; private repositories are not supported.',
            404,
          )
        if (response.status === 401 && token)
          throw new ResolveError(
            'GitHub rejected this server’s access token. The site owner needs to renew GITHUB_TOKEN.',
            502,
          )
        if (response.status === 401 || response.status === 403)
          throw new ResolveError(
            'GitHub denied anonymous access. Use a public repository; authentication is not supported.',
            403,
          )
        if (response.status >= 300 && response.status < 400)
          throw new ResolveError(
            'GitHub redirected this source. Paste its current repository URL; redirects are not followed.',
            422,
          )
        throw new ResolveError(
          `GitHub returned HTTP ${response.status}. Retry later.`,
          502,
        )
      }
      const length = response.headers.get('content-length')
      if (length !== null && Number(length) > maxBytes) {
        void response.body?.cancel().catch(() => {})
        throw new ResolveError(
          'GitHub metadata exceeds the response size limit. Use a smaller source.',
          422,
        )
      }
      if (!response.body)
        throw new ResolveError('GitHub returned an empty response body.', 502)
      reader = response.body.getReader()
      let bytes = 0
      const chunks: Uint8Array[] = []
      while (true) {
        const chunk = await waitWithSignal(reader.read(), requestSignal)
        if (chunk.done) break
        bytes += chunk.value.byteLength
        totalBytes += chunk.value.byteLength
        if (bytes > maxBytes)
          throw new ResolveError(
            'GitHub metadata exceeds the response size limit. Use a smaller repository or skill.',
            422,
          )
        if (totalBytes > limits.totalBytes)
          throw new ResolveError(
            'Discovery exceeded its metadata size limit. Use a link to a specific skill directory.',
            422,
          )
        chunks.push(chunk.value)
      }
      requestSignal.throwIfAborted()
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(
          Buffer.concat(chunks, bytes),
        )
      } catch {
        throw new ResolveError('GitHub metadata must be valid UTF-8.', 422)
      }
    } catch (error) {
      if (requestSignal.aborted) {
        throw new ResolveError(
          signal.aborted && signal.reason?.name !== 'TimeoutError'
            ? 'Source resolution was cancelled.'
            : 'GitHub discovery timed out. Retry or use a smaller source.',
          signal.aborted && signal.reason?.name !== 'TimeoutError' ? 499 : 504,
        )
      }
      if (error instanceof ResolveError) throw error
      throw new ResolveError(
        'Could not read GitHub. Check your network connection and retry.',
        502,
      )
    } finally {
      if (reader) {
        void reader.cancel().catch(() => {})
        reader.releaseLock()
      }
    }
  }

  async function json(url: string, maxBytes = 64 * 1024): Promise<unknown> {
    const body = await text(url, maxBytes)
    try {
      return JSON.parse(body)
    } catch {
      throw new ResolveError(
        'GitHub returned invalid JSON metadata. Retry later.',
        502,
      )
    }
  }

  return { text, json }
}
