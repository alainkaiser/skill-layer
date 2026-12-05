import type { LibraryDocument, ResolvedSource } from '~/data/library'
import { parseAuditReport, parseCompareResult } from '../../shared/audit'
import type { SharedCollection } from '../../shared/collection-sharing'
import { parseLibrary, parseResolvedSource } from '../../shared/library-schema'

async function checkedResponse(response: Response) {
  if (response.ok) return response
  if (response.status === 401)
    window.dispatchEvent(new Event('skill-layer-auth-lost'))
  const body: unknown = await response.json().catch(() => null)
  const message =
    body &&
    typeof body === 'object' &&
    'error' in body &&
    typeof body.error === 'string'
      ? body.error
      : `The server returned an error (${response.status}).`
  throw new Error(message)
}

export async function saveLibrary(
  library: LibraryDocument,
  account: string,
): Promise<LibraryDocument> {
  const response = await checkedResponse(
    await fetch('/api/library', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Skill-Layer-Account': account,
      },
      body: JSON.stringify(library),
    }),
  )
  return parseLibrary(await response.json())
}

export async function resolveSource(
  reference: string,
  signal: AbortSignal,
  account: string,
): Promise<ResolvedSource> {
  const response = await checkedResponse(
    await fetch('/api/resolve', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Skill-Layer-Account': account,
      },
      body: JSON.stringify({ reference }),
      signal,
    }),
  )
  return parseResolvedSource(await response.json())
}

export async function importCollection(
  collection: SharedCollection,
  revision: number,
  account: string,
) {
  const response = await checkedResponse(
    await fetch('/api/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Skill-Layer-Account': account,
      },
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
      'The server returned an invalid import response. Reload the app.',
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

async function localFetch(input: string, init: RequestInit) {
  try {
    return await fetch(input, init)
  } catch (error) {
    if (init.signal?.aborted) throw error
    throw new Error(
      'Skill Layer is no longer running. Run npx skill-layer again and open the address it prints.',
    )
  }
}

export async function auditDefaults(signal: AbortSignal) {
  const response = await checkedResponse(
    await localFetch('/api/audit/defaults', {
      headers: { 'X-Skill-Layer': '1' },
      signal,
    }),
  )
  const body: unknown = await response.json()
  if (
    !body ||
    typeof body !== 'object' ||
    !('projectPath' in body) ||
    (body.projectPath !== null && typeof body.projectPath !== 'string')
  )
    throw new Error('The local server returned invalid audit defaults.')
  return body.projectPath
}

export async function scanLocalSkills(
  projectPath: string,
  signal: AbortSignal,
) {
  const response = await checkedResponse(
    await localFetch('/api/audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Skill-Layer': '1' },
      body: JSON.stringify({ projectPath }),
      signal,
    }),
  )
  return parseAuditReport(await response.json())
}

export async function compareSkillCopies(
  reportId: string,
  entryIds: string[],
  signal: AbortSignal,
) {
  const response = await checkedResponse(
    await localFetch('/api/audit/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Skill-Layer': '1' },
      body: JSON.stringify({ reportId, entryIds }),
      signal,
    }),
  )
  return parseCompareResult(await response.json())
}

export async function exportLibrary(account: string): Promise<Blob> {
  const response = await checkedResponse(
    await fetch(`/api/export?account=${encodeURIComponent(account)}`, {
      cache: 'no-store',
    }),
  )
  return response.blob()
}

export async function verifyAccount(account: string) {
  await checkedResponse(
    await fetch(`/api/session?account=${encodeURIComponent(account)}`, {
      cache: 'no-store',
    }),
  )
}
