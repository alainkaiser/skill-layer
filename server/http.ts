import { constants } from 'node:fs'
import { open, realpath, stat } from 'node:fs/promises'
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { AuditReport } from '../shared/audit.js'
import { hasControlCharacters } from '../shared/library-schema.js'
import { auditSkills, parseAuditRequest } from './audit.js'
import { compareCopies } from './compare.js'
import { HttpError, hasCode } from './errors.js'

const mimeTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

function json(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  response.end(JSON.stringify(body))
}

function authorize(request: IncomingMessage, origin: string) {
  const host = new URL(origin).host
  if (
    request.headersDistinct.host?.length !== 1 ||
    request.headers.host !== host
  ) {
    throw new HttpError(
      403,
      'Invalid request host. Use the printed 127.0.0.1 URL.',
    )
  }
  if (
    request.headers.origin !== undefined &&
    request.headers.origin !== origin
  ) {
    throw new HttpError(403, 'Cross-origin requests are not allowed.')
  }
  const site = request.headers['sec-fetch-site']
  if (site !== undefined && site !== 'same-origin' && site !== 'none') {
    throw new HttpError(403, 'Cross-origin requests are not allowed.')
  }
  if (request.headers.referer !== undefined) {
    let referringOrigin: string
    try {
      referringOrigin = new URL(request.headers.referer).origin
    } catch {
      throw new HttpError(403, 'Invalid request referrer.')
    }
    if (referringOrigin !== origin)
      throw new HttpError(403, 'Cross-origin requests are not allowed.')
  }
}

function pathname(request: IncomingMessage): string {
  const raw = request.url ?? '/'
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.length > 8_192) {
    throw new HttpError(400, 'Invalid request path.')
  }
  let decoded: string
  try {
    decoded = decodeURIComponent(raw.split('?')[0])
  } catch {
    throw new HttpError(400, 'Invalid request path encoding.')
  }
  if (
    decoded.includes('\\') ||
    hasControlCharacters(decoded) ||
    decoded.split('/').some((part) => part === '.' || part === '..')
  ) {
    throw new HttpError(400, 'Invalid request path.')
  }
  return decoded
}

async function readJson(
  request: IncomingMessage,
  limit: number,
): Promise<unknown> {
  if (
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
      request.headers['content-type'] ?? '',
    )
  ) {
    throw new HttpError(415, 'Content-Type must be application/json.')
  }
  if (
    request.headers['content-encoding'] !== undefined &&
    request.headers['content-encoding'] !== 'identity'
  ) {
    throw new HttpError(415, 'Encoded request bodies are not supported.')
  }
  const contentLength = request.headers['content-length']
  if (contentLength !== undefined && Number(contentLength) > limit)
    throw new HttpError(413, 'Request body is too large.')
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += bytes.length
    if (size > limit) throw new HttpError(413, 'Request body is too large.')
    chunks.push(bytes)
  }
  try {
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
    )
  } catch {
    throw new HttpError(400, 'Request body must be valid UTF-8 JSON.')
  }
}

function parseCompareRequest(
  value: unknown,
  reports: Map<string, AuditReport>,
) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== 2 ||
    !('reportId' in value) ||
    !('entryIds' in value) ||
    typeof value.reportId !== 'string' ||
    !Array.isArray(value.entryIds) ||
    value.entryIds.length < 2 ||
    value.entryIds.length > 16 ||
    value.entryIds.some((id) => typeof id !== 'string' || id.length > 16) ||
    new Set(value.entryIds).size !== value.entryIds.length
  )
    throw new HttpError(400, 'Choose between 2 and 16 copies to compare.')
  const report = reports.get(value.reportId)
  if (!report)
    throw new HttpError(
      409,
      'This audit is no longer available. Run the audit again, then compare.',
    )
  const ids: string[] = value.entryIds
  const finding = report.findings.find((item) =>
    ids.every((id) => item.entryIds.includes(id)),
  )
  if (!finding)
    throw new HttpError(
      400,
      'Only copies from one audit finding can be compared.',
    )
  return {
    reportId: report.id,
    name: finding.name,
    entries: ids.map((id) => {
      const entry = report.entries.find((item) => item.id === id)
      if (!entry) throw new HttpError(400, 'Unknown audit copy.')
      return entry
    }),
  }
}

function inside(root: string, candidate: string): boolean {
  const path = relative(root, candidate)
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}

async function staticFile(
  root: string,
  path: string,
): Promise<string | undefined> {
  const candidate = resolve(root, `.${path}`)
  if (!inside(root, candidate)) throw new HttpError(403, 'Forbidden file path.')
  try {
    const canonical = await realpath(candidate)
    if (!inside(root, canonical))
      throw new HttpError(403, 'Forbidden file path.')
    return (await stat(canonical)).isFile() ? canonical : undefined
  } catch (error) {
    if (hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')) return undefined
    throw error
  }
}

export async function startServer(options: {
  staticDir: string
  port?: number
  audit?: typeof auditSkills
  compare?: typeof compareCopies
  defaultProject?: string
}): Promise<{ url: string; close: () => Promise<void> }> {
  const root = await realpath(options.staticDir).catch((error: unknown) => {
    if (hasCode(error, 'ENOENT'))
      throw new Error(
        `Missing production build: ${options.staticDir}. Run npm run build first.`,
      )
    throw error
  })
  const index = await staticFile(root, '/index.html')
  if (!index)
    throw new Error(
      `Missing production build: ${join(root, 'index.html')}. Run npm run build first.`,
    )
  let origin = ''
  let closing: Promise<void> | undefined
  const resolutions = new Set<AbortController>()
  let active: {
    kind: 'audit' | 'compare'
    controller: AbortController
    done: Promise<void>
  } | null = null
  // Recent reports stay in memory so comparisons reference server-side entries, never client paths.
  const reports = new Map<string, AuditReport>()
  const server = createServer(
    {
      maxHeaderSize: 16_384,
      requestTimeout: 15_000,
      headersTimeout: 10_000,
      keepAliveTimeout: 5_000,
    },
    (request, response) => {
      response.setHeader('X-Content-Type-Options', 'nosniff')
      response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
      response.setHeader('Referrer-Policy', 'same-origin')
      response.setHeader('X-Frame-Options', 'DENY')
      response.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
      )
      void handle(request, response).catch((error: unknown) => {
        if (response.headersSent) {
          response.destroy(error instanceof Error ? error : undefined)
          return
        }
        response.setHeader('Connection', 'close')
        const status = error instanceof HttpError ? error.status : 500
        json(response, status, {
          error:
            error instanceof HttpError
              ? error.message
              : 'Local audit operation failed. Check the terminal for details.',
        })
        if (!(error instanceof HttpError))
          process.stderr.write(
            `${error instanceof Error ? error.message : String(error)}\n`,
          )
      })
    },
  )

  async function handle(request: IncomingMessage, response: ServerResponse) {
    authorize(request, origin)
    const path = pathname(request)
    if (path === '/api' || path.startsWith('/api/')) {
      if (request.headers['x-skill-layer'] !== '1')
        throw new HttpError(
          403,
          'API requests require the X-Skill-Layer: 1 header.',
        )
      if (path === '/api/audit/defaults' && request.method === 'GET') {
        json(response, 200, { projectPath: options.defaultProject ?? null })
        return
      }
      if (
        (path === '/api/audit' || path === '/api/audit/compare') &&
        request.method === 'POST'
      ) {
        const body = await readJson(request, 16_384)
        const compareInput =
          path === '/api/audit/compare'
            ? parseCompareRequest(body, reports)
            : null
        const input = compareInput ? null : parseAuditRequest(body)
        // A new audit replaces a running comparison, whose results would
        // belong to the report being replaced; otherwise one job runs at a time.
        if (active?.kind === 'compare' && !compareInput) {
          active.controller.abort()
          await active.done
        }
        if (active)
          throw new HttpError(
            409,
            'A local audit or comparison is already running. Try again when it finishes.',
          )
        const controller = new AbortController()
        let finished = () => {}
        active = {
          kind: compareInput ? 'compare' : 'audit',
          controller,
          done: new Promise((resolve) => {
            finished = resolve
          }),
        }
        resolutions.add(controller)
        const disconnected = () => controller.abort()
        response.once('close', disconnected)
        try {
          if (compareInput) {
            json(
              response,
              200,
              await (options.compare ?? compareCopies)(
                compareInput.name,
                compareInput.reportId,
                compareInput.entries,
                { signal: controller.signal },
              ),
            )
            return
          }
          const report = await (options.audit ?? auditSkills)(input ?? {}, {
            signal: controller.signal,
          })
          reports.set(report.id, report)
          for (const id of reports.keys())
            if (reports.size > 4) reports.delete(id)
          json(response, 200, report)
        } catch (error) {
          if (error instanceof HttpError) throw error
          if (
            controller.signal.aborted ||
            (error instanceof Error &&
              ['TimeoutError', 'AbortError'].includes(error.name))
          )
            throw new HttpError(
              504,
              compareInput
                ? 'The comparison was interrupted. Try again when the local app is available.'
                : 'The audit was interrupted. Run it again when the local app is available.',
            )
          throw error
        } finally {
          active = null
          finished()
          resolutions.delete(controller)
          response.off('close', disconnected)
        }
        return
      }
      if (
        path === '/api/audit' ||
        path === '/api/audit/compare' ||
        path === '/api/audit/defaults'
      )
        throw new HttpError(405, 'Method not allowed.')
      throw new HttpError(404, 'API route not found.')
    }
    if (request.method !== 'GET' && request.method !== 'HEAD')
      throw new HttpError(405, 'Method not allowed.')
    if (path.split('/').some((part) => part.startsWith('.')))
      throw new HttpError(404, 'File not found.')
    let file = await staticFile(root, path)
    if (!file && !path.split('/').some((part) => part.includes('.')))
      file = await staticFile(root, '/index.html')
    if (!file) throw new HttpError(404, 'File not found.')
    const handle = await open(
      file,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
    )
    try {
      const metadata = await handle.stat()
      response.writeHead(200, {
        'Content-Type': mimeTypes[extname(file)] ?? 'application/octet-stream',
        'Content-Length': metadata.size,
        'Cache-Control': 'no-cache',
      })
      if (request.method === 'HEAD') response.end()
      else
        await pipeline(handle.createReadStream({ autoClose: false }), response)
    } finally {
      await handle.close()
    }
  }

  await new Promise<void>((resolveListening, reject) => {
    server.once('error', reject)
    server.listen(options.port ?? 0, '127.0.0.1', () => {
      server.off('error', reject)
      resolveListening()
    })
  })
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Server did not acquire a TCP address.')
  origin = `http://127.0.0.1:${address.port}`
  return {
    url: origin,
    close: () => {
      closing ??= (async () => {
        for (const controller of resolutions)
          controller.abort(new Error('Server is shutting down.'))
        const stopped = new Promise<void>((resolveClosed, reject) =>
          server.close((error) => (error ? reject(error) : resolveClosed())),
        )
        const timeout = setTimeout(() => server.closeAllConnections(), 5_000)
        timeout.unref()
        try {
          await stopped
        } finally {
          clearTimeout(timeout)
        }
      })()
      return closing
    },
  }
}
