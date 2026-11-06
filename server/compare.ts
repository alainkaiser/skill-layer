import { createHash } from 'node:crypto'
import { lstat, opendir, readlink, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type {
  AuditEntry,
  CompareCopy,
  CompareFile,
  CompareResult,
  CompareState,
} from '../shared/audit.js'
import { compareAreas } from '../shared/audit.js'
import { digestInspected, inspectFile, readInspected } from './files.js'
import { readMetadata } from './skill-metadata.js'

const limits = {
  copies: 16,
  depth: 8,
  entriesPerCopy: 4000,
  entries: 16_000,
  fields: 32,
  fileBytes: 8_388_608,
  totalBytes: 67_108_864,
  definitionBytes: 262_144,
  rows: 2000,
}
const excluded = new Set(['.git', '.DS_Store'])

type Item = Omit<CompareState, 'variant'>
type Walk = {
  status: CompareCopy['status']
  items: Map<string, Item>
  notes: string[]
  bytes: number
}

function area(path: string): CompareFile['area'] {
  if (path === 'SKILL.md') return 'definition'
  const first = path.split('/')[0]
  return first === 'scripts' || first === 'references' || first === 'assets'
    ? first
    : 'other'
}

function stateKey(item: Item) {
  return item.type === 'file'
    ? `file:${item.digest}`
    : item.type === 'link'
      ? `link:${item.linkTarget}`
      : item.type
}

const unread = (reason: string, bytes: number | null = null): Item => ({
  type: 'unread',
  bytes,
  lines: null,
  digest: '',
  linkTarget: '',
  reason,
})

/**
 * Compares complete skill folders by relative path and SHA-256 content
 * evidence. File links are hashed through to the regular file they reach,
 * even outside the folder; folder and broken links are compared by their
 * link text. Only digests and sizes leave the server, and nothing is executed.
 */
export async function compareCopies(
  name: string,
  reportId: string,
  entries: AuditEntry[],
  { signal }: { signal?: AbortSignal } = {},
): Promise<CompareResult> {
  if (entries.length < 2 || entries.length > limits.copies)
    throw new Error('Compare between 2 and 16 copies.')
  const budget = AbortSignal.timeout(20_000)
  const scanSignal = AbortSignal.any([budget, ...(signal ? [signal] : [])])
  let totalEntries = 0
  let totalBytes = 0
  let timedOut = false

  async function walk(folder: string): Promise<Walk> {
    const result: Walk = {
      status: 'complete',
      items: new Map(),
      notes: [],
      bytes: 0,
    }
    const partial = (note: string) => {
      result.status = 'partial'
      if (!result.notes.includes(note)) result.notes.push(note)
    }
    const queue = [{ relative: '', depth: 0 }]
    let entries = 0
    while (queue.length) {
      const next = queue.shift()
      if (!next) break
      if (timedOut) {
        partial('The 20-second comparison limit was reached.')
        return result
      }
      let dir: Awaited<ReturnType<typeof opendir>>
      try {
        dir = await opendir(join(folder, next.relative))
      } catch {
        signal?.throwIfAborted()
        partial('Some folders could not be read.')
        continue
      }
      try {
        for await (const child of dir) {
          scanSignal.throwIfAborted()
          if (excluded.has(child.name)) continue
          const relative = next.relative
            ? `${next.relative}/${child.name}`
            : child.name
          const absolute = join(folder, relative)
          // Folders count too, so a wide tree of empty folders stays bounded.
          if (
            ++entries > limits.entriesPerCopy ||
            ++totalEntries > limits.entries
          ) {
            partial('The entry-count limit was reached.')
            return result
          }
          if (child.isDirectory()) {
            if (next.depth + 1 >= limits.depth)
              partial('Folders deeper than eight levels were not compared.')
            else queue.push({ relative, depth: next.depth + 1 })
            continue
          }
          try {
            const info = await lstat(absolute)
            const linkTarget = info.isSymbolicLink()
              ? await readlink(absolute)
              : ''
            // File links are compared by the content they reach; other links by their text.
            const file = info.isSymbolicLink()
              ? await inspectFile(absolute).catch(() => null)
              : info.isFile()
                ? {
                    target: absolute,
                    size: info.size,
                    ino: info.ino,
                    dev: info.dev,
                    identity: '',
                  }
                : null
            if (!file) {
              result.items.set(relative, {
                type: linkTarget ? 'link' : 'special',
                bytes: null,
                lines: null,
                digest: '',
                linkTarget,
                reason: linkTarget ? '' : 'Not a regular file; not read',
              })
              continue
            }
            if (file.size > limits.fileBytes) {
              result.items.set(relative, unread('Larger than 8 MiB', file.size))
              partial('Files larger than 8 MiB were not compared.')
              continue
            }
            if (totalBytes + file.size > limits.totalBytes) {
              result.items.set(
                relative,
                unread('Size limit reached', file.size),
              )
              partial('The 64 MiB comparison limit was reached.')
              continue
            }
            totalBytes += file.size
            const digest = await digestInspected(
              file,
              limits.fileBytes,
              scanSignal,
            )
            result.bytes += digest.bytes
            result.items.set(relative, {
              type: 'file',
              bytes: digest.bytes,
              lines: digest.lines,
              digest: digest.digest,
              linkTarget,
              reason: '',
            })
          } catch {
            scanSignal.throwIfAborted()
            result.items.set(relative, unread('Could not be read safely'))
            partial(
              'Some files could not be read or changed during the comparison.',
            )
          }
        }
      } catch (error) {
        signal?.throwIfAborted()
        if (!budget.aborted) throw error
        timedOut = true
        partial('The 20-second comparison limit was reached.')
        return result
      } finally {
        await dir.close().catch(() => undefined)
      }
    }
    return result
  }

  const copies: CompareCopy[] = []
  const walks: Walk[] = []
  const definitions: (ReturnType<typeof readMetadata> | null)[] = []
  for (const [index, entry] of entries.entries()) {
    const folder = dirname(entry.path)
    const label = String.fromCharCode(65 + index)
    let target = ''
    let walked: Walk
    let sameFolderAs = ''
    try {
      target = await realpath(folder)
      const earlier = copies.findIndex((copy) => copy.target === target)
      if (target !== entry.folder)
        walked = {
          status: 'unreadable',
          items: new Map(),
          notes: ['This folder changed since the audit. Run the audit again.'],
          bytes: 0,
        }
      else if (earlier >= 0) {
        sameFolderAs = copies[earlier].label
        walked = walks[earlier]
      } else walked = await walk(target)
    } catch {
      signal?.throwIfAborted()
      walked = {
        status: 'unreadable',
        items: new Map(),
        notes: ['This folder could not be read.'],
        bytes: 0,
      }
    }
    let definition: ReturnType<typeof readMetadata> | null = null
    try {
      const file = await inspectFile(join(folder, 'SKILL.md'))
      if (file && file.size <= limits.definitionBytes)
        definition = readMetadata(
          new TextDecoder('utf-8', { fatal: true }).decode(
            await readInspected(file, limits.definitionBytes, scanSignal),
          ),
          entry.directoryName,
        )
    } catch {
      signal?.throwIfAborted()
    }
    definitions.push(definition)
    walks.push(walked)
    copies.push({
      entryId: entry.id,
      label,
      folder,
      target,
      status: walked.status,
      files: walked.items.size,
      bytes: walked.bytes,
      packageGroup: '',
      sameFolderAs,
      notes: walked.notes,
    })
  }
  signal?.throwIfAborted()

  const packages = new Map<string, string>()
  for (const [index, copy] of copies.entries()) {
    if (copy.status !== 'complete') continue
    const fingerprint = createHash('sha256')
    for (const [path, item] of [...walks[index].items].sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    ))
      fingerprint.update(`${path}\0${stateKey(item)}\n`)
    const key = fingerprint.digest('hex')
    copy.packageGroup = packages.get(key) ?? String(packages.size + 1)
    packages.set(key, copy.packageGroup)
  }

  const paths = new Set(walks.flatMap((walked) => [...walked.items.keys()]))
  const differences: CompareFile[] = []
  let identicalFiles = 0
  for (const path of paths) {
    // A path missing from an incomplete copy may simply not have been reached.
    const items = walks.map(
      (walked) =>
        walked.items.get(path) ??
        (walked.status === 'complete'
          ? null
          : unread(
              walked.status === 'unreadable'
                ? 'Folder not read'
                : 'Not reached; this copy was not fully compared',
            )),
    )
    const keys = items.map((item) =>
      item && item.type !== 'unread' ? stateKey(item) : null,
    )
    if (keys.every((key) => key !== null && key === keys[0])) {
      identicalFiles++
      continue
    }
    const variants = new Map<string, string>()
    differences.push({
      path,
      area: area(path),
      states: items.map((item, index) => {
        if (!item) return null
        const key = keys[index]
        const variant = key
          ? (variants.get(key) ?? String(variants.size + 1))
          : ''
        if (key) variants.set(key, variant)
        return {
          ...item,
          variant,
          digest: item.digest.slice(0, 12),
        }
      }),
    })
  }
  differences.sort(
    (a, b) =>
      compareAreas.indexOf(a.area) - compareAreas.indexOf(b.area) ||
      (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
  )
  const notes = [
    'Not compared: .git folders and .DS_Store files. File links are compared by the content they reach; folder links by their link text, without following them.',
  ]
  if (differences.length > limits.rows)
    notes.push(
      `Only the first ${limits.rows.toLocaleString('en-US')} of ${differences.length.toLocaleString('en-US')} differing paths are listed.`,
    )

  let definitionFields: string[] = []
  let definitionBody: CompareResult['definitionBody'] = 'unknown'
  if (definitions.every((definition) => definition?.fields)) {
    const parsed = definitions.map((definition) => definition?.fields ?? {})
    const keys = new Set(parsed.flatMap((fields) => Object.keys(fields)))
    const differing = [...keys].filter((key) => {
      const values = parsed.map((fields) => JSON.stringify(fields[key]))
      return values.some((value) => value !== values[0])
    })
    definitionFields = differing
      .slice(0, limits.fields)
      .map((key) => (key.length > 120 ? `${key.slice(0, 120)}…` : key))
    if (differing.length > limits.fields)
      definitionFields.push(`${differing.length - limits.fields} more`)
    const bodies = definitions.map((definition) => definition?.body)
    definitionBody = bodies.every((body) => body === bodies[0])
      ? 'same'
      : 'different'
  }
  return {
    reportId,
    name,
    copies,
    differences: differences.slice(0, limits.rows),
    identicalFiles,
    definitionFields,
    definitionBody,
    notes,
  }
}
