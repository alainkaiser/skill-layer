import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, opendir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { parseDocument } from 'yaml'
import type {
  AuditEntry,
  AuditFinding,
  AuditIssue,
  AuditReport,
  AuditRoot,
} from '../shared/audit.js'
import { hasControlCharacters } from '../shared/library-schema.js'
import { HttpError, hasCode } from './errors.js'

const limits = {
  entries: 5000,
  skills: 2000,
  depth: 8,
  fileBytes: 262_144,
  totalBytes: 16_777_216,
}
const ignored = new Set([
  'node_modules',
  'vendor',
  'build',
  'dist',
  '__pycache__',
])
const locations = ['agents', 'claude', 'codex', 'cursor'] as const
type ReadSkill = Omit<AuditEntry, 'contentGroup'> & {
  identity: string
  digest: string
}

export function parseAuditRequest(value: unknown): { projectPath?: string } {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => key !== 'projectPath')
  )
    throw new HttpError(400, 'Choose an optional project folder to scan.')
  if (!('projectPath' in value) || value.projectPath === '') return {}
  if (
    typeof value.projectPath !== 'string' ||
    value.projectPath.length > 4096 ||
    hasControlCharacters(value.projectPath)
  )
    throw new HttpError(400, 'Enter a valid project folder path.')
  const path = value.projectPath.trim()
  if (!isAbsolute(path) && !path.startsWith('~/'))
    throw new HttpError(
      400,
      'Use an absolute project folder path, or start it with ~/.',
    )
  return { projectPath: path }
}

function metadata(
  content: string,
  fallback: string,
): { name: string; problem: string | null } {
  const header = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(
    content,
  )?.[1]
  if (header === undefined)
    return {
      name: fallback,
      problem:
        'No YAML frontmatter. Some tools fall back to the folder name; others may skip this skill.',
    }
  if (Buffer.byteLength(header) > 32_768)
    return {
      name: fallback,
      problem: 'Frontmatter exceeds the 32 KiB audit limit.',
    }
  let value: unknown
  try {
    const document = parseDocument(header, { strict: true, uniqueKeys: true })
    if (document.errors.length || document.warnings.length)
      throw new Error('Invalid YAML')
    value = document.toJS({ maxAliasCount: 50 })
  } catch {
    return {
      name: fallback,
      problem:
        'Malformed or unsupported YAML frontmatter. Check the file before relying on discovery.',
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return { name: fallback, problem: 'Frontmatter must be a YAML mapping.' }
  if (
    !('name' in value) ||
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    value.name.length > 256 ||
    hasControlCharacters(value.name)
  )
    return {
      name: fallback,
      problem:
        'Missing or invalid name. The folder name is used for this comparison; support varies by tool.',
    }
  const name = value.name.trim()
  if (
    !('description' in value) ||
    typeof value.description !== 'string' ||
    !value.description.trim()
  )
    return {
      name,
      problem:
        'Missing description. Some tools may not discover or automatically select this skill.',
    }
  if (name !== fallback)
    return {
      name,
      problem: `Declared name "${name}" differs from folder "${fallback}". The Agent Skills format expects them to match; naming and discovery can vary between tools.`,
    }
  return { name, problem: null }
}

function groupBy<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const id = key(item)
    const group = groups.get(id) ?? []
    group.push(item)
    groups.set(id, group)
  }
  return [...groups.values()]
}

function findingsFor(skills: ReadSkill[], roots: AuditRoot[]): AuditFinding[] {
  const findings: AuditFinding[] = []
  for (const group of groupBy(skills, (entry) => entry.identity)) {
    if (group.length > 1)
      findings.push({
        kind: 'shared',
        name: group[0].name,
        entryIds: group.map((entry) => entry.id),
      })
  }
  for (const group of groupBy(skills, (entry) => entry.name.toLowerCase())) {
    if (new Set(group.map((entry) => entry.identity)).size < 2) continue
    findings.push({
      kind:
        new Set(group.map((entry) => entry.digest)).size > 1
          ? 'conflict'
          : 'matching',
      name: group[0].name,
      entryIds: group.map((entry) => entry.id),
    })
  }
  const claudeRoots = new Map(
    roots
      .filter((root) => root.location === 'claude')
      .map((root) => [root.id, root]),
  )
  for (const group of groupBy(
    skills.filter(
      (entry) =>
        claudeRoots.get(entry.rootId)?.path === dirname(dirname(entry.path)),
    ),
    (entry) => entry.directoryName,
  )) {
    const personal = group.filter(
      (entry) => claudeRoots.get(entry.rootId)?.scope === 'user',
    )
    const project = group.filter(
      (entry) => claudeRoots.get(entry.rootId)?.scope === 'project',
    )
    if (
      personal.some((first) =>
        project.some((second) => first.identity !== second.identity),
      )
    )
      findings.push({
        kind: 'claude-precedence',
        name: group[0].directoryName,
        entryIds: [...personal, ...project].map((entry) => entry.id),
      })
  }
  return findings
}

export async function auditSkills(
  { projectPath }: { projectPath?: string } = {},
  { home = homedir(), signal }: { home?: string; signal?: AbortSignal } = {},
): Promise<AuditReport> {
  const userHome = await realpath(home)
  const budget = AbortSignal.timeout(20_000)
  const scanSignal = AbortSignal.any([budget, ...(signal ? [signal] : [])])
  let project: string | null = null
  if (projectPath) {
    const expanded = projectPath.startsWith('~/')
      ? join(userHome, projectPath.slice(2))
      : projectPath
    try {
      project = await realpath(expanded)
      if (!(await stat(project)).isDirectory()) throw new Error('Not a folder')
      if (project === userHome) throw new Error('Home is not a project')
    } catch {
      throw new HttpError(
        400,
        'Choose an existing project folder, separate from your home folder.',
      )
    }
  }
  const roots: AuditRoot[] = []
  for (const [scope, base] of [
    ['user', userHome],
    ['project', project],
  ] as const) {
    if (!base) continue
    for (const location of locations)
      roots.push({
        id: `${scope}-${location}`,
        label: `${scope === 'user' ? 'User' : 'Project'} · .${location}/skills`,
        path: resolve(base, `.${location}`, 'skills'),
        scope,
        location,
        status: 'scanned',
      })
  }
  const skills: ReadSkill[] = []
  const issues: AuditIssue[] = []
  let entryCount = 0
  let totalBytes = 0
  let exhausted = false
  function issue(
    root: AuditRoot,
    kind: AuditIssue['kind'],
    path: string,
    message: string,
    coverage: 'complete' | 'partial' = 'partial',
  ) {
    issues.push({ rootId: root.id, kind, path, message })
    if (coverage === 'partial') root.status = 'partial'
  }
  async function readSkill(
    root: AuditRoot,
    directory: string,
  ): Promise<boolean> {
    const path = join(directory, 'SKILL.md')
    let handle: Awaited<ReturnType<typeof open>> | undefined
    let found = false
    try {
      const link = await lstat(path)
      found = true
      const target = await realpath(path)
      const info = link.isSymbolicLink() ? await lstat(target) : link
      if (!info.isFile()) {
        issue(
          root,
          'unsafe-file',
          path,
          'SKILL.md does not resolve to a regular file. Special files and directories are not read.',
        )
        return true
      }
      if (info.size > limits.fileBytes) {
        issue(root, 'limit', path, 'SKILL.md exceeds the 256 KiB audit limit.')
        return true
      }
      if (
        skills.length >= limits.skills ||
        totalBytes + info.size > limits.totalBytes
      ) {
        exhausted = true
        issue(
          root,
          'limit',
          directory,
          'The scan reached its 2,000-skill or 16 MiB limit. Remaining locations were not fully checked.',
        )
        return true
      }
      handle = await open(
        target,
        constants.O_RDONLY |
          (constants.O_NOFOLLOW ?? 0) |
          (constants.O_NONBLOCK ?? 0),
      )
      const opened = await handle.stat()
      if (
        !opened.isFile() ||
        opened.ino !== info.ino ||
        opened.dev !== info.dev ||
        opened.size > limits.fileBytes
      )
        throw new Error('File changed')
      const buffer = Buffer.alloc(limits.fileBytes + 1)
      let length = 0
      while (length < buffer.length) {
        scanSignal.throwIfAborted()
        const { bytesRead } = await handle.read(
          buffer,
          length,
          buffer.length - length,
          null,
        )
        if (!bytesRead) break
        length += bytesRead
      }
      totalBytes += length
      if (length > limits.fileBytes || totalBytes > limits.totalBytes) {
        exhausted = totalBytes > limits.totalBytes
        issue(
          root,
          'limit',
          path,
          'The file changed or exceeded an audit size limit. It was not compared.',
        )
        return true
      }
      const bytes = buffer.subarray(0, length)
      const parsed = metadata(
        new TextDecoder('utf-8', { fatal: true }).decode(bytes),
        basename(directory),
      )
      if (parsed.problem)
        issue(root, 'metadata', path, parsed.problem, 'complete')
      skills.push({
        id: String(skills.length),
        rootId: root.id,
        name: parsed.name,
        directoryName: basename(directory),
        path,
        target,
        identity:
          opened.ino === 0 ? `path:${target}` : `${opened.dev}:${opened.ino}`,
        digest: createHash('sha256').update(bytes).digest('hex'),
      })
      return true
    } catch (error) {
      scanSignal.throwIfAborted()
      if (!found && hasCode(error, 'ENOENT')) return false
      issue(
        root,
        'unreadable',
        path,
        'Could not safely read this skill. Check permissions, encoding, and whether its files changed during the scan.',
      )
      return true
    } finally {
      await handle?.close()
    }
  }
  async function walk(
    root: AuditRoot,
    directory: string,
    ancestors: Set<string>,
    depth: number,
  ) {
    scanSignal.throwIfAborted()
    if (exhausted) {
      root.status = 'partial'
      return
    }
    if (depth === 0 && ++entryCount > limits.entries) {
      exhausted = true
      issue(
        root,
        'limit',
        directory,
        'The scan reached its 5,000-entry limit. Remaining locations were not fully checked.',
      )
      return
    }
    let target: string
    try {
      const link = await lstat(directory)
      try {
        target = await realpath(directory)
      } catch (error) {
        if (
          link.isSymbolicLink() &&
          (hasCode(error, 'ENOENT') || hasCode(error, 'ELOOP'))
        ) {
          issue(
            root,
            'broken-link',
            directory,
            'This link has no reachable target. Restore its source or remove it manually after checking your setup.',
            depth === 0 ? 'partial' : 'complete',
          )
          return
        }
        throw error
      }
      if (!(await stat(target)).isDirectory()) {
        if (depth === 0)
          issue(
            root,
            'unsafe-file',
            directory,
            'This skill location points to a file rather than a directory.',
          )
        return
      }
      if (ancestors.has(target)) {
        issue(
          root,
          'cycle',
          directory,
          'A circular folder link was skipped.',
          'complete',
        )
        return
      }
      if (await readSkill(root, directory)) return
      if (ignored.has(basename(directory))) return
      if (depth >= limits.depth) {
        issue(
          root,
          'limit',
          directory,
          'Folders deeper than eight levels are not scanned.',
        )
        return
      }
      const next = new Set([...ancestors, target])
      const dir = await opendir(directory)
      for await (const child of dir) {
        scanSignal.throwIfAborted()
        if (exhausted) {
          root.status = 'partial'
          break
        }
        if (++entryCount > limits.entries) {
          exhausted = true
          issue(
            root,
            'limit',
            directory,
            'The scan reached its 5,000-entry limit. Remaining locations were not fully checked.',
          )
          break
        }
        if (
          child.name.startsWith('.') ||
          (!child.isDirectory() && !child.isSymbolicLink())
        )
          continue
        await walk(root, join(directory, child.name), next, depth + 1)
      }
    } catch (error) {
      scanSignal.throwIfAborted()
      if (hasCode(error, 'ENOENT') && depth === 0) {
        root.status = 'missing'
        return
      }
      issue(
        root,
        'unreadable',
        directory,
        'This folder could not be read. Check access permissions and whether it still exists.',
      )
    }
  }
  for (const [index, root] of roots.entries()) {
    try {
      await walk(root, root.path, new Set(), 0)
    } catch (error) {
      signal?.throwIfAborted()
      if (!budget.aborted) throw error
      for (const remaining of roots.slice(index))
        issue(
          remaining,
          'limit',
          remaining.path,
          'The 20-second scan limit was reached. Results collected so far are shown; this location was not fully checked.',
        )
      break
    }
  }
  signal?.throwIfAborted()
  const contentGroups = new Map<string, Map<string, string>>()
  const entries = skills.map(({ identity: _identity, digest, ...entry }) => {
    const name = entry.name.toLowerCase()
    const groups = contentGroups.get(name) ?? new Map<string, string>()
    const contentGroup = groups.get(digest) ?? String(groups.size + 1)
    groups.set(digest, contentGroup)
    contentGroups.set(name, groups)
    return { ...entry, contentGroup }
  })
  return {
    scannedAt: new Date().toISOString(),
    projectPath: project,
    roots,
    entries,
    findings: findingsFor(skills, roots),
    issues,
  }
}
