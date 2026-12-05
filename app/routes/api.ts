import { authContext, requireAccount } from '~/services/auth.server'
import { readLibrary, writeLibrary } from '~/services/library.server'
import { resolveSkills } from '../../server/resolve'
import {
  MAX_COLLECTION_BYTES,
  parseSharedCollection,
  prepareCollectionImport,
} from '../../shared/collection-sharing'
import {
  hasControlCharacters,
  MAX_LIBRARY_BYTES,
  MAX_REFERENCE_LENGTH,
  parseLibrary,
  parseResolvedSource,
} from '../../shared/library-schema'
import { ResolveError } from '../../shared/resolver-error'
import type { Route } from './+types/api'

async function body(request: Request, limit: number): Promise<unknown> {
  if (
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
      request.headers.get('Content-Type') ?? '',
    )
  )
    throw new Response('Content-Type must be application/json.', {
      status: 415,
    })
  if (
    request.headers.get('Content-Encoding') &&
    request.headers.get('Content-Encoding') !== 'identity'
  )
    throw new Response('Encoded request bodies are not supported.', {
      status: 415,
    })
  if (Number(request.headers.get('Content-Length')) > limit)
    throw new Response('Request body is too large.', { status: 413 })
  const reader = request.body?.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  if (reader) {
    for (;;) {
      const next = await reader.read()
      if (next.done) break
      total += next.value.byteLength
      if (total > limit) {
        await reader.cancel()
        throw new Response('Request body is too large.', { status: 413 })
      }
      chunks.push(next.value)
    }
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new Response('Request body must be valid UTF-8 JSON.', {
      status: 400,
    })
  }
}

function validate<T>(parse: () => T): T {
  try {
    return parse()
  } catch (error) {
    throw new Response(
      error instanceof Error ? error.message : 'Invalid input.',
      { status: 400 },
    )
  }
}

async function errorResponse(error: unknown) {
  if (error instanceof Response)
    return Response.json(
      { error: (await error.text()) || error.statusText || 'Request failed.' },
      { status: error.status },
    )
  if (error instanceof ResolveError) {
    if (error.status >= 500) console.error(error)
    return Response.json({ error: error.message }, { status: error.status })
  }
  console.error(error)
  return Response.json(
    { error: 'The server could not complete this request.' },
    { status: 500 },
  )
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  try {
    const scope = context.get(authContext)
    const expected = new URL(request.url).searchParams.get('account')
    if (!expected)
      throw new Response('Account is required.', {
        status: 400,
        statusText: 'Account is required.',
      })
    const user = await requireAccount(scope, expected)
    if (params.operation === 'session')
      return Response.json({ account: user.id })
    if (params.operation === 'export')
      return new Response(
        `${JSON.stringify(await readLibrary(scope.client, user.id))}\n`,
        {
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition':
              'attachment; filename="skill-layer-library.json"',
          },
        },
      )
    throw new Response('Not found.', { status: 404, statusText: 'Not found.' })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  try {
    const scope = context.get(authContext)
    const expected = request.headers.get('X-Skill-Layer-Account')
    if (!expected)
      throw new Response('Account is required.', {
        status: 400,
        statusText: 'Account is required.',
      })
    const user = await requireAccount(scope, expected)
    if (params.operation === 'library' && request.method === 'PUT') {
      const input = await body(request, MAX_LIBRARY_BYTES)
      const library = validate(() => parseLibrary(input))
      return Response.json(await writeLibrary(scope.client, user.id, library))
    }
    if (params.operation === 'import' && request.method === 'POST') {
      const input = await body(request, MAX_COLLECTION_BYTES + 1024)
      if (
        !input ||
        typeof input !== 'object' ||
        Array.isArray(input) ||
        Object.keys(input).length !== 2 ||
        !('collection' in input) ||
        !('revision' in input) ||
        !Number.isSafeInteger(input.revision)
      )
        throw new Response('Invalid collection import.', { status: 400 })
      const shared = validate(() => parseSharedCollection(input.collection))
      const current = await readLibrary(scope.client, user.id)
      if (current.revision !== input.revision)
        throw new Response(
          'Library changed in another session. Reload before trying again.',
          {
            status: 409,
            statusText:
              'Library changed in another session. Reload before trying again.',
          },
        )
      const prepared = validate(() => prepareCollectionImport(current, shared))
      const library = await writeLibrary(
        scope.client,
        user.id,
        prepared.library,
        prepared.library === current,
      )
      return Response.json({ library, collectionId: prepared.collection.id })
    }
    if (params.operation === 'resolve' && request.method === 'POST') {
      const input = await body(request, 16384)
      if (
        !input ||
        typeof input !== 'object' ||
        Array.isArray(input) ||
        Object.keys(input).length !== 1 ||
        !('reference' in input) ||
        typeof input.reference !== 'string' ||
        !input.reference.trim() ||
        input.reference.length > MAX_REFERENCE_LENGTH ||
        hasControlCharacters(input.reference, true)
      )
        throw new Response('Enter a valid skill link or install command.', {
          status: 400,
        })
      const signal = AbortSignal.any([
        request.signal,
        AbortSignal.timeout(30000),
      ])
      return Response.json(
        parseResolvedSource(
          await resolveSkills(input.reference.trim(), {
            signal,
            token: process.env.GITHUB_TOKEN || undefined,
          }),
        ),
      )
    }
    throw new Response('Not found.', { status: 404, statusText: 'Not found.' })
  } catch (error) {
    return errorResponse(error)
  }
}
