import type { LibraryDocument, ResolvedSource } from '~/data/library'
import { parseAuditReport } from '../../shared/audit'
import type { SharedCollection } from '../../shared/collection-sharing'
import { parseLibrary, parseResolvedSource } from '../../shared/library-schema'

async function checkedResponse(response: Response) {
  if (response.ok) return response
  const body: unknown = await response.json()
  const message =
    body &&
    typeof body === 'object' &&
    'error' in body &&
    typeof body.error === 'string'
      ? body.error
      : `The local server returned an error (${response.status}).`
  throw new Error(message)
}

export async function loadLibrary(
  signal?: AbortSignal,
): Promise<LibraryDocument> {
  const response = await checkedResponse(
    await fetch('/api/library', { signal, headers: { 'X-Skill-Layer': '1' } }),
  )
  return parseLibrary(await response.json())
}

export async function saveLibrary(
  library: LibraryDocument,
): Promise<LibraryDocument> {
  const response = await checkedResponse(
    await fetch('/api/library', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Skill-Layer': '1' },
      body: JSON.stringify(library),
    }),
  )
  return parseLibrary(await response.json())
}

export async function resolveSource(
  reference: string,
  signal: AbortSignal,
): Promise<ResolvedSource> {
  const response = await checkedResponse(
    await fetch('/api/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Skill-Layer': '1' },
      body: JSON.stringify({ reference }),
      signal,
    }),
  )
  return parseResolvedSource(await response.json())
}

export async function importCollection(
  collection: SharedCollection,
  revision: number,
) {
  const response = await checkedResponse(
    await fetch('/api/collections/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Skill-Layer': '1' },
      body: JSON.stringify({ collection, revision }),
    }),
  )
  const body: unknown = await response.json()
  if (
    !body ||
    typeof body !== 'object' ||
    !('library' in body) ||
    !('collectionId' in body)
  )
    throw new Error(
      'The local server returned an invalid import response. Reload the app.',
    )
  const library = parseLibrary(body.library)
  const result = library.collections.find(
    (item) => item.id === body.collectionId,
  )
  if (!result)
    throw new Error(
      'The imported collection could not be found. Reload the app.',
    )
  return { library, result }
}

export async function scanLocalSkills(
  projectPath: string,
  signal: AbortSignal,
) {
  const response = await checkedResponse(
    await fetch('/api/audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Skill-Layer': '1' },
      body: JSON.stringify({ projectPath }),
      signal,
    }),
  )
  return parseAuditReport(await response.json())
}
