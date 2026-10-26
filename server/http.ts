import { constants } from 'node:fs'
import { open, realpath, stat } from 'node:fs/promises'
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import {
  MAX_COLLECTION_BYTES,
  parseSharedCollection,
  prepareCollectionImport,
} from '../shared/collection-sharing.js'
import type { ResolvedSource } from '../shared/library.js'
import {
  hasControlCharacters,
  MAX_LIBRARY_BYTES,
  MAX_REFERENCE_LENGTH,
  parseResolvedSource,
  REFERENCE_TOO_LONG_MESSAGE,
} from '../shared/library-schema.js'
import { ResolveError } from '../shared/resolver-error.js'
import { auditSkills, parseAuditRequest } from './audit.js'
import { HttpError, hasCode } from './errors.js'
import type { LibraryStore } from './store.js'

export type Resolver = (
  reference: string,
  options?: { signal?: AbortSignal },
) => Promise<ResolvedSource>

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

function parseReference(value: unknown): string {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    Object.keys(value).length !== 1 ||
    !('reference' in value) ||
    typeof value.reference !== 'string'
  )
    throw new HttpError(
      400,
      'We couldn’t read this preview request. Reload the app and try again.',
    )
  if (!value.reference.trim())
    throw new HttpError(400, 'Paste a skill link or install command.')
  if (value.reference.length > MAX_REFERENCE_LENGTH)
    throw new HttpError(400, REFERENCE_TOO_LONG_MESSAGE)
  if (hasControlCharacters(value.reference, true))
    throw new HttpError(
      400,
      'The pasted text contains unsupported characters. Copy the link or command again.',
    )
  return value.reference.trim()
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
  store: LibraryStore
  resolveSkills: Resolver
  staticDir: string
  port?: number
  audit?: typeof auditSkills
}): Promise<{ url: string; close: () => Promise<void> }> {
  const root = await realpath(options.staticDir)
  const index = await staticFile(root, '/index.html')
  if (!index)
    throw new Error(`Missing production build: ${join(root, 'index.html')}`)
  let origin = ''
  let closing: Promise<void> | undefined
  const resolutions = new Set<AbortController>()
  let auditing = false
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
              : 'Local library operation failed. Check the terminal for details.',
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
      if (path === '/api/audit' && request.method === 'POST') {
        const input = parseAuditRequest(await readJson(request, 16_384))
        if (auditing)
          throw new HttpError(
            409,
            'A local audit is already running. Try again when it finishes.',
          )
        auditing = true
        const controller = new AbortController()
        resolutions.add(controller)
        const disconnected = () => controller.abort()
        response.once('close', disconnected)
        try {
          json(
            response,
            200,
            await (options.audit ?? auditSkills)(input, {
              signal: controller.signal,
            }),
          )
        } catch (error) {
          if (error instanceof HttpError) throw error
          if (
            controller.signal.aborted ||
            (error instanceof Error &&
              ['TimeoutError', 'AbortError'].includes(error.name))
          )
            throw new HttpError(
              504,
              'The audit was interrupted. Run it again when the local app is available.',
            )
          throw error
        } finally {
          auditing = false
          resolutions.delete(controller)
          response.off('close', disconnected)
        }
        return
      }
      if (path === '/api/library' && request.method === 'GET') {
        json(response, 200, await options.store.read())
        return
      }
      if (path === '/api/collections/import' && request.method === 'POST') {
        const input = await readJson(request, MAX_COLLECTION_BYTES + 1024)
        if (
          typeof input !== 'object' ||
          input === null ||
          Array.isArray(input) ||
          !('revision' in input) ||
          !Number.isSafeInteger(input.revision) ||
          !('collection' in input) ||
          Object.keys(input).length !== 2
        )
          throw new HttpError(
            400,
            'We couldn’t read this collection import. Reload the app and try again.',
          )
        let shared: ReturnType<typeof parseSharedCollection>
        try {
          shared = parseSharedCollection(input.collection)
        } catch (error) {
          throw new HttpError(
            400,
            error instanceof Error
              ? error.message
              : 'Invalid shared collection.',
          )
        }
        const current = await options.store.read()
        if (input.revision !== current.revision)
          throw new HttpError(
            409,
            'Library changed in another tab. Reload it before importing again.',
          )
        let prepared: ReturnType<typeof prepareCollectionImport>
        try {
          prepared = prepareCollectionImport(current, shared)
        } catch (error) {
          throw new HttpError(
            400,
            error instanceof Error
              ? error.message
              : 'This collection could not be imported.',
          )
        }
        const library =
          prepared.library === current
            ? current
            : await options.store.update(prepared.library)
        json(response, 200, { library, collectionId: prepared.collection.id })
        return
      }
      if (path === '/api/library' && request.method === 'PUT') {
        json(
          response,
          200,
          await options.store.update(
            await readJson(request, MAX_LIBRARY_BYTES),
          ),
        )
        return
      }
      if (path === '/api/resolve' && request.method === 'POST') {
        const reference = parseReference(await readJson(request, 16_384))
        const controller = new AbortController()
        const timer = setTimeout(
          () => controller.abort(new Error('Source resolution timed out.')),
          30_000,
        )
        timer.unref()
        resolutions.add(controller)
        const disconnected = () =>
          controller.abort(new Error('Client disconnected.'))
        response.once('close', disconnected)
        try {
          const result = await options.resolveSkills(reference, {
            signal: controller.signal,
          })
          json(response, 200, parseResolvedSource(result))
        } catch (error) {
          if (error instanceof HttpError) throw error
          if (error instanceof ResolveError)
            throw new HttpError(error.status, error.message)
          throw new HttpError(
            controller.signal.aborted ? 504 : 422,
            error instanceof Error
              ? error.message
              : 'Could not resolve this source.',
          )
        } finally {
          clearTimeout(timer)
          resolutions.delete(controller)
          response.off('close', disconnected)
        }
        return
      }
      if (
        path === '/api/library' ||
        path === '/api/collections/import' ||
        path === '/api/resolve' ||
        path === '/api/audit'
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
        await options.store.close()
      })()
      return closing
    },
  }
}
