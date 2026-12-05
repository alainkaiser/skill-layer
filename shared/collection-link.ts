import {
  MAX_COLLECTION_BYTES,
  parseSharedCollection,
  type SharedCollection,
} from './collection-sharing.js'

export const collectionLinkKey = 'collection'
const maxEncodedLength = 1_000_000
const tooLarge = new Error(
  'This collection is too large to import (maximum 512 KiB). Ask for a smaller collection.',
)

function toBase64Url(bytes: Uint8Array) {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

function fromBase64Url(text: string) {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'))
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

async function collect(stream: ReadableStream<Uint8Array>, limit: number) {
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = stream.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > limit) {
      await reader.cancel()
      throw tooLarge
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

/** The collection travels in the URL fragment, which browsers never send to the server. */
export async function collectionLink(origin: string, shared: string) {
  const compressed = await collect(
    new Blob([shared])
      .stream()
      .pipeThrough(new CompressionStream('deflate-raw')),
    Number.POSITIVE_INFINITY,
  )
  return `${origin}/#${collectionLinkKey}=${toBase64Url(compressed)}`
}

export function linkedCollectionData(hash: string): string | null {
  const prefix = `#${collectionLinkKey}=`
  return hash.startsWith(prefix) ? hash.slice(prefix.length) : null
}

export async function readCollectionLink(
  data: string,
): Promise<SharedCollection> {
  const invalid = new Error(
    'This collection link is incomplete or damaged. Ask the sender to copy the link again.',
  )
  if (!data || data.length > maxEncodedLength || !/^[\w-]+$/.test(data))
    throw invalid
  let text: string
  try {
    const bytes = await collect(
      new Blob([fromBase64Url(data)])
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw')),
      MAX_COLLECTION_BYTES,
    )
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch (error) {
    if (error === tooLarge) throw error
    throw invalid
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error(
      'This link doesn’t hold a Skill Layer collection. Ask the sender to copy the link again.',
    )
  }
  return parseSharedCollection(value)
}
