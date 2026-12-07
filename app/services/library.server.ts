import type { SupabaseClient } from '@supabase/supabase-js'
import type { LibraryDocument } from '../../shared/library'
import { parseLibrary } from '../../shared/library-schema'

export function selectLibrary(client: SupabaseClient) {
  return Promise.resolve(
    client.from('libraries').select('owner_id, document').maybeSingle(),
  )
}

export async function readLibrary(
  client: SupabaseClient,
  owner: string,
  selected = selectLibrary(client),
): Promise<LibraryDocument> {
  const { data, error, status } = await selected
  if (error) {
    if (status === 401)
      throw new Response('Your session ended. Sign in again.', { status: 401 })
    throw new Response('Your library could not be read. Try again.', {
      status: 503,
    })
  }
  if (!data) return { version: 1, revision: 0, skills: [], collections: [] }
  if (data.owner_id !== owner)
    throw new Response('Your account changed. Sign in again.', { status: 401 })
  try {
    return parseLibrary(data.document)
  } catch {
    throw new Response('Your stored library could not be read.', {
      status: 500,
    })
  }
}

export async function writeLibrary(
  client: SupabaseClient,
  owner: string,
  library: LibraryDocument,
  noop = false,
): Promise<LibraryDocument> {
  const { data, error, status } = await client.rpc('save_library', {
    p_expected_owner: owner,
    p_expected_revision: library.revision,
    p_document: library,
    p_noop: noop,
  })
  if (error) {
    if (
      status === 401 ||
      (error.code === '42501' &&
        error.message === 'Account changed. Sign in again.')
    )
      throw new Response('Your account changed. Sign in again.', {
        status: 401,
      })
    if (error.code === 'P0001')
      throw new Response(error.message, { status: 409 })
    if (error.code === '22023')
      throw new Response(error.message, { status: 400 })
    throw new Response('Your library could not be saved. Try again.', {
      status: 503,
    })
  }
  return parseLibrary(data)
}
