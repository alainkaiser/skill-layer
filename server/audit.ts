import { createHash, randomUUID } from 'node:crypto'
import { constants, type Dir } from 'node:fs'
import { access, lstat, opendir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path'
import {
  type AuditEntry,
  type AuditFinding,
  type AuditIssue,
  type AuditReport,
  type AuditRoot,
  rootLocations,
} from '../shared/audit.js'
import { hasControlCharacters } from '../shared/library-schema.js'
import { HttpError, hasCode } from './errors.js'
import { FileChangedError, inspectFile, readInspected } from './files.js'
import {
  type HarnessSettings,
  interpretSkill,
  readHarnessSettings,
} from './harnesses.js'
import {
  type CodexReading,
  codexReading,
  linkedPaths,
  openaiPolicy,
  readMetadata,
} from './skill-metadata.js'
import { parseYaml } from './yaml.js'

const limits = {
  entries: 5000,
  skills: 2000,
  depth: 8,
  fileBytes: 262_144,
  sideFileBytes: 65_536,
  totalBytes: 16_777_216,
  nestedEntries: 20_000,
  nestedDepth: 6,
  nestedRoots: 50,
  parents: 32,
  missingLinks: 10,
  checks: 4000,
}
/** Directory entries one root may read before the next root takes a turn. */
const quantum = 32
const ignored = new Set([
  'node_modules',
  'vendor',
  'build',
  'dist',
  '__pycache__',
])
const nestedLocations = ['agents', 'claude', 'cursor', 'grok'] as const

export type SystemRoot = Pick<AuditRoot, 'path' | 'location' | 'label'>

export function defaultSystemRoots(platform = process.platform): SystemRoot[] {
  const claude =
    platform === 'darwin'
      ? '/Library/Application Support/ClaudeCode'
      : platform === 'win32'
        ? 'C:\\Program Files\\ClaudeCode'
        : '/etc/claude-code'
  return [
    {
      path: join(claude, '.claude', 'skills'),
      location: 'claude',
      label: 'Claude Code managed',
    },
    ...(platform === 'win32'
      ? []
      : [
          {
            path: '/etc/codex/skills',
            location: 'codex' as const,
            label: 'Codex admin',
          },
        ]),
  ]
}

type ReadSkill = Omit<AuditEntry, 'contentGroup' | 'id' | 'visibility'> & {
  identity: string
  digest: string
  depth: number
  area: string
  flags: ReturnType<typeof readMetadata>['flags']
  codex: CodexReading
  codexManualOnly: boolean
  checks: { kind: AuditIssue['kind']; message: string }[]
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

function inside(parent: string, child: string) {
  const path = relative(parent, child)
  return (
    !!path && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
  )
}

// Claude Code documents enterprise over personal over project for one folder
// name, and local skills over skills synced from claude.ai.
const claudeTier: Partial<Record<AuditRoot['scope'], number>> = {
  system: 0,
  user: 1,
  project: 2,
  parent: 2,
}
const syncedTier = 3

function findingsFor(
  skills: (ReadSkill & { id: string })[],
  roots: AuditRoot[],
): AuditFinding[] {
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
  const rootById = new Map(roots.map((root) => [root.id, root]))
  const direct = skills.filter((entry) => {
    const root = rootById.get(entry.rootId)
    return (
      entry.synced ||
      (root?.location === 'claude' &&
        claudeTier[root.scope] !== undefined &&
        entry.depth === 1 &&
        entry.directoryName.toLowerCase() !== 'synced')
    )
  })
  for (const group of groupBy(direct, (entry) =>
    entry.directoryName.toLowerCase(),
  )) {
    const tier = (entry: ReadSkill) =>
      entry.synced
        ? syncedTier
        : (claudeTier[rootById.get(entry.rootId)?.scope ?? 'nested'] ??
          syncedTier)
    const ordered = [...group].sort((a, b) => tier(a) - tier(b))
    if (
      ordered.some((first) =>
        ordered.some(
          (second) =>
            tier(first) < tier(second) && first.identity !== second.identity,
        ),
      )
    )
      findings.push({
        kind: 'claude-precedence',
        name: group[0].directoryName,
        entryIds: ordered.map((entry) => entry.id),
      })
  }
  return findings
}

async function repositoryRoot(project: string, home: string) {
  let directory = project
  for (let index = 0; index <= limits.parents; index++) {
    if (directory === home) return null
    try {
      await lstat(join(directory, '.git'))
      return directory
    } catch (error) {
      if (!hasCode(error, 'ENOENT') && !hasCode(error, 'ENOTDIR')) return null
    }
    const parent = dirname(directory)
    if (parent === directory) return null
    directory = parent
  }
  return null
}

type Task = { directory: string; ancestors: Set<string>; depth: number }
type RootScan = {
  root: AuditRoot
  area: string
  queue: Task[]
  listing: { dir: Dir; task: Task; ancestors: Set<string> } | null
}

export async function auditSkills(
  { projectPath }: { projectPath?: string } = {},
  {
    home = homedir(),
    signal,
    systemRoots = defaultSystemRoots(),
  }: { home?: string; signal?: AbortSignal; systemRoots?: SystemRoot[] } = {},
): Promise<AuditReport> {
  signal?.throwIfAborted()
  const userHome = await realpath(home)
  const budget = AbortSignal.timeout(20_000)
  const scanSignal = AbortSignal.any([budget, ...(signal ? [signal] : [])])
  let project: string | null = null
  if (projectPath) {
    const expanded = projectPath.startsWith('~/')
      ? join(userHome, projectPath.slice(2))
      : projectPath
    const shown = hasControlCharacters(projectPath)
      ? 'This project folder'
      : projectPath
    const cannotOpen = () =>
      new HttpError(400, `Can’t open ${shown}. Check its permissions.`)
    try {
      project = await realpath(expanded)
    } catch (error) {
      throw hasCode(error, 'EACCES')
        ? cannotOpen()
        : new HttpError(400, `No folder at ${shown}.`)
    }
    let folder: boolean
    try {
      folder = (await stat(project)).isDirectory()
    } catch {
      throw cannotOpen()
    }
    if (!folder)
      throw new HttpError(
        400,
        `${shown} is a file. Choose the folder that contains it.`,
      )
    if (project === userHome)
      throw new HttpError(
        400,
        'That is your home folder, which the audit always checks. Choose a project inside it, or leave the project out.',
      )
    try {
      await access(project, constants.R_OK | constants.X_OK)
    } catch {
      throw cannotOpen()
    }
  }
  const settings: HarnessSettings = await readHarnessSettings(
    userHome,
    project,
    signal,
  )
  const scans: RootScan[] = []
  const issues: AuditIssue[] = []
  function addRoot(
    root: Omit<AuditRoot, 'id' | 'status'>,
    area = '',
  ): AuditRoot {
    const added: AuditRoot = {
      ...root,
      id: `root-${scans.length}`,
      status: 'scanned',
    }
    scans.push({
      root: added,
      area,
      queue: [{ directory: added.path, ancestors: new Set(), depth: 0 }],
      listing: null,
    })
    return added
  }
  function issue(
    root: AuditRoot,
    kind: AuditIssue['kind'],
    path: string,
    message: string,
    coverage: 'complete' | 'partial' = 'partial',
  ) {
    issues.push({ rootId: root.id, entryId: null, kind, path, message })
    if (coverage === 'partial') root.status = 'partial'
  }
  for (const [scope, base] of [
    ['user', userHome],
    ['project', project],
  ] as const) {
    if (!base) continue
    for (const location of rootLocations)
      addRoot({
        label: `${scope === 'user' ? 'User' : 'Project'} · .${location}/skills`,
        path: resolve(base, `.${location}`, 'skills'),
        scope,
        location,
      })
  }
  const repository = project ? await repositoryRoot(project, userHome) : null
  if (project && repository && repository !== project) {
    let directory = dirname(project)
    while (inside(repository, directory) || directory === repository) {
      for (const location of ['claude', 'agents', 'grok'] as const)
        addRoot({
          label: `Parent · ${relative(dirname(repository), directory)}/.${location}/skills`,
          path: join(directory, `.${location}`, 'skills'),
          scope: 'parent',
          location,
        })
      if (directory === repository) break
      directory = dirname(directory)
    }
  }
  for (const root of systemRoots) addRoot({ ...root, scope: 'system' })

  const nested = project
    ? await findNestedRoots(project, scanSignal, signal)
    : { roots: [], incomplete: '' }
  for (const found of nested.roots)
    addRoot(
      {
        label: `Nested · ${found.area}/.${found.location}/skills`,
        path: join(project ?? '', found.area, `.${found.location}`, 'skills'),
        scope: 'nested',
        location: found.location,
      },
      found.area,
    )

  const skills: ReadSkill[] = []
  let entryCount = 0
  let totalBytes = 0
  let stopped: string | null = null

  /** Returns null when the shared byte budget cannot fit the file. */
  async function readSide(path: string) {
    const file = await inspectFile(path)
    if (!file || file.size > limits.sideFileBytes) throw new FileChangedError()
    if (totalBytes + file.size > limits.totalBytes) return null
    const bytes = await readInspected(file, limits.sideFileBytes, scanSignal)
    totalBytes += bytes.length
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  }

  async function exists(path: string) {
    try {
      await stat(path)
      return true
    } catch (error) {
      if (hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')) return false
      return true
    }
  }

  async function readSkill(
    scan: RootScan,
    task: Task,
  ): Promise<'skill' | 'none' | 'budget'> {
    const { root } = scan
    const directory = task.directory
    const path = join(directory, 'SKILL.md')
    let found = false
    try {
      await lstat(path)
      found = true
      const file = await inspectFile(path)
      if (!file) {
        issue(
          root,
          'unsafe-file',
          path,
          'SKILL.md does not resolve to a regular file. Special files and directories are not read.',
        )
        return 'skill'
      }
      if (file.size > limits.fileBytes) {
        issue(root, 'limit', path, 'SKILL.md exceeds the 256 KiB audit limit.')
        return 'skill'
      }
      if (
        skills.length >= limits.skills ||
        totalBytes + file.size > limits.totalBytes
      ) {
        stopped ??=
          'The scan reached its 2,000-skill or 16 MiB limit. This location was not fully checked.'
        return 'budget'
      }
      const bytes = await readInspected(file, limits.fileBytes, scanSignal)
      totalBytes += bytes.length
      const content = new TextDecoder('utf-8', {
        fatal: true,
        ignoreBOM: true,
      }).decode(bytes)
      const parsed = readMetadata(content, basename(directory))
      const checks: ReadSkill['checks'] = [...parsed.problems]
      const folder = await realpath(directory)
      const missing: string[] = []
      for (const linked of linkedPaths(parsed.body))
        if (!(await exists(join(directory, linked)))) missing.push(linked)
      for (const linked of missing.slice(0, limits.missingLinks))
        checks.push({
          kind: 'missing-resource',
          message: `Linked file “${linked}” was not found in this skill folder.`,
        })
      if (missing.length > limits.missingLinks)
        checks.push({
          kind: 'missing-resource',
          message: `${missing.length - limits.missingLinks} more linked files were not found in this skill folder.`,
        })
      let codexManualOnly = false
      const openai = join(directory, 'agents', 'openai.yaml')
      if (await exists(openai)) {
        try {
          const text = await readSide(openai)
          if (text === null)
            issue(
              root,
              'limit',
              openai,
              'agents/openai.yaml was not read because the scan reached its 16 MiB limit.',
            )
          const policy = openaiPolicy(text === null ? null : parseYaml(text))
          codexManualOnly = policy.manualOnly
          for (const icon of new Set(policy.icons))
            if (!(await exists(join(directory, icon))))
              checks.push({
                kind: 'missing-resource',
                message: `Icon “${icon}” named in agents/openai.yaml was not found.`,
              })
        } catch {
          scanSignal.throwIfAborted()
          checks.push({
            kind: 'portability',
            message:
              'agents/openai.yaml could not be read as YAML within 64 KiB; Codex may ignore its settings.',
          })
        }
      }
      const segments = relative(root.path, directory).split(sep)
      skills.push({
        rootId: root.id,
        name: parsed.name,
        directoryName: basename(directory),
        path,
        target: file.target,
        folder,
        synced:
          root.scope === 'user' &&
          root.location === 'claude' &&
          segments.length >= 2 &&
          segments[0] === 'synced',
        identity: file.identity,
        digest: createHash('sha256').update(bytes).digest('hex'),
        depth: task.depth,
        area: scan.area,
        flags: parsed.flags,
        codex: codexReading(content, basename(directory)),
        codexManualOnly,
        checks,
      })
      return 'skill'
    } catch (error) {
      scanSignal.throwIfAborted()
      if (!found && hasCode(error, 'ENOENT')) return 'none'
      issue(
        root,
        'unreadable',
        path,
        'Could not safely read this skill. Check permissions, encoding, and whether its files changed during the scan.',
      )
      return 'skill'
    }
  }

  /**
   * Visits one queued folder: reads its SKILL.md or opens it for listing.
   * Returns false when a scan limit stopped the visit before it finished.
   */
  async function visit(scan: RootScan, task: Task): Promise<boolean> {
    const { root } = scan
    const { directory, depth } = task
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
          return true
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
        return true
      }
      if (task.ancestors.has(target)) {
        issue(
          root,
          'cycle',
          directory,
          'A circular folder link was skipped.',
          'complete',
        )
        return true
      }
      if (depth > 0) {
        const read = await readSkill(scan, task)
        if (read === 'budget') return false
        if (read !== 'none') return true
      }
      if (depth > 0 && ignored.has(basename(directory))) return true
      if (depth >= limits.depth) {
        issue(
          root,
          'limit',
          directory,
          'Folders deeper than eight levels are not scanned.',
        )
        return true
      }
      scan.listing = {
        dir: await opendir(directory),
        task,
        ancestors: new Set([...task.ancestors, target]),
      }
      return true
    } catch (error) {
      scanSignal.throwIfAborted()
      if (
        (hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')) &&
        depth === 0
      ) {
        root.status = 'missing'
        return true
      }
      issue(
        root,
        'unreadable',
        directory,
        'This folder could not be read. Check access permissions and whether it still exists.',
      )
      return true
    }
  }

  /** Reads up to one quantum of entries from the root's open folder. */
  async function list(scan: RootScan) {
    const listing = scan.listing
    if (!listing) return
    try {
      for (let index = 0; index < quantum; index++) {
        scanSignal.throwIfAborted()
        if (entryCount >= limits.entries) {
          stopped ??=
            'The scan reached its 5,000-entry limit. This location was not fully checked.'
          return
        }
        const child = await listing.dir.read()
        if (!child) {
          scan.listing = null
          await listing.dir.close()
          return
        }
        entryCount++
        if (
          child.name.startsWith('.') ||
          (!child.isDirectory() && !child.isSymbolicLink())
        )
          continue
        scan.queue.push({
          directory: join(listing.task.directory, child.name),
          ancestors: listing.ancestors,
          depth: listing.task.depth + 1,
        })
      }
    } catch {
      scanSignal.throwIfAborted()
      scan.listing = null
      await listing.dir.close().catch(() => undefined)
      issue(
        scan.root,
        'unreadable',
        listing.task.directory,
        'This folder could not be read. Check access permissions and whether it still exists.',
      )
    }
  }

  // Round-robin: each root takes a bounded turn, and folders are visited
  // breadth-first, so one large root cannot exhaust the shared budget before
  // ordinary skill folders in the other roots are examined.
  const pending = (scan: RootScan) => !!scan.listing || scan.queue.length > 0
  try {
    while (!stopped) {
      const active = scans.filter(pending)
      if (!active.length) break
      for (const scan of active) {
        if (stopped) break
        scanSignal.throwIfAborted()
        if (scan.listing) await list(scan)
        // The folder leaves the queue only once visited, so a folder
        // interrupted by a limit keeps its location incomplete.
        else if (await visit(scan, scan.queue[0])) scan.queue.shift()
      }
    }
  } catch (error) {
    signal?.throwIfAborted()
    if (!budget.aborted) throw error
    stopped =
      'The 20-second scan limit was reached. Results collected so far are shown; this location was not fully checked.'
  } finally {
    for (const scan of scans)
      await scan.listing?.dir.close().catch(() => undefined)
  }
  signal?.throwIfAborted()
  if (stopped)
    for (const scan of scans)
      if (pending(scan))
        issue(
          scan.root,
          'limit',
          scan.listing?.task.directory ??
            scan.queue[0]?.directory ??
            scan.root.path,
          stopped,
        )

  const order = new Map(scans.map((scan, index) => [scan.root.id, index]))
  skills.sort(
    (a, b) =>
      (order.get(a.rootId) ?? 0) - (order.get(b.rootId) ?? 0) ||
      (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
  )
  const identified = skills.map((skill, index) => ({
    ...skill,
    id: String(index),
  }))
  const rootById = new Map(scans.map((scan) => [scan.root.id, scan.root]))
  const contentGroups = new Map<string, Map<string, string>>()
  let listedChecks = 0
  let omitted: (typeof identified)[number] | undefined
  const entries = identified.map((skill): AuditEntry => {
    const name = skill.name.toLowerCase()
    const groups = contentGroups.get(name) ?? new Map<string, string>()
    const contentGroup = groups.get(skill.digest) ?? String(groups.size + 1)
    groups.set(skill.digest, contentGroup)
    contentGroups.set(name, groups)
    const root = rootById.get(skill.rootId)
    if (!root) throw new Error('Unknown audit root.')
    for (const check of skill.checks)
      if (listedChecks++ >= limits.checks) omitted ??= skill
      else
        issues.push({
          rootId: skill.rootId,
          entryId: skill.id,
          kind: check.kind,
          path: skill.path,
          message: check.message,
        })
    return {
      id: skill.id,
      rootId: skill.rootId,
      name: skill.name,
      directoryName: skill.directoryName,
      path: skill.path,
      target: skill.target,
      folder: skill.folder,
      contentGroup,
      synced: skill.synced,
      visibility: interpretSkill({ ...skill, root }, settings, userHome),
    }
  })
  if (omitted)
    issues.push({
      rootId: omitted.rootId,
      entryId: null,
      kind: 'limit',
      path: omitted.path,
      message: `${(listedChecks - limits.checks).toLocaleString('en-US')} more skill checks, starting with this skill, were found but are not listed.`,
    })
  return {
    id: randomUUID(),
    scannedAt: new Date().toISOString(),
    projectPath: project,
    repositoryRoot: repository,
    roots: scans.map((scan) => scan.root),
    entries,
    findings: findingsFor(identified, [...rootById.values()]),
    issues,
    settings: settings.sources,
    nestedSearch: !project
      ? { status: 'not-run', message: '' }
      : nested.incomplete
        ? { status: 'partial', message: nested.incomplete }
        : {
            status: 'complete',
            message: `${nested.roots.length} nested skill ${nested.roots.length === 1 ? 'folder' : 'folders'} found`,
          },
  }
}

type NestedRoot = {
  area: string
  location: (typeof nestedLocations)[number]
}

/**
 * Finds skill folders inside nested project folders without following links,
 * skipping hidden, dependency and build folders.
 */
async function findNestedRoots(
  project: string,
  scanSignal: AbortSignal,
  signal?: AbortSignal,
): Promise<{ roots: NestedRoot[]; incomplete: string }> {
  const roots: NestedRoot[] = []
  const unopened: string[] = []
  const queue = [{ directory: project, depth: 0 }]
  let entries = 0
  const deadline = AbortSignal.any([scanSignal, AbortSignal.timeout(5_000)])
  const result = (limit = '') => {
    const count = unopened.length
    return {
      roots,
      incomplete: [
        limit,
        count
          ? `Couldn’t open ${count} project ${count === 1 ? 'folder' : 'folders'}, starting with ${relative(project, unopened[0]) || 'the project folder itself'}. Skill folders inside ${count === 1 ? 'it' : 'them'} may be missing from this report.`
          : '',
      ]
        .filter(Boolean)
        .join(' '),
    }
  }
  const recordUnopened = (error: unknown, path: string) => {
    deadline.throwIfAborted()
    if (!hasCode(error, 'ENOENT') && !hasCode(error, 'ENOTDIR'))
      unopened.push(path)
  }
  try {
    while (queue.length) {
      const next = queue.shift()
      if (!next) break
      let dir: Dir
      try {
        dir = await opendir(next.directory)
      } catch (error) {
        recordUnopened(error, next.directory)
        continue
      }
      try {
        for await (const child of dir) {
          deadline.throwIfAborted()
          if (++entries > limits.nestedEntries)
            return result(
              'Nested project folders were searched only partly (20,000-entry limit). Skill folders deeper in the project may be missing from this report.',
            )
          if (!child.isDirectory()) continue
          const location = nestedLocations.find(
            (item) => child.name === `.${item}`,
          )
          if (next.depth > 0 && location) {
            try {
              if (
                (
                  await stat(join(next.directory, child.name, 'skills'))
                ).isDirectory()
              ) {
                roots.push({
                  area: relative(project, next.directory).split(sep).join('/'),
                  location,
                })
                if (roots.length >= limits.nestedRoots)
                  return result(
                    'More than 50 nested skill folders were found; the rest were not scanned.',
                  )
              }
            } catch (error) {
              recordUnopened(error, join(next.directory, child.name))
            }
            continue
          }
          if (
            child.name.startsWith('.') ||
            ignored.has(child.name) ||
            next.depth + 1 > limits.nestedDepth
          )
            continue
          queue.push({
            directory: join(next.directory, child.name),
            depth: next.depth + 1,
          })
        }
      } finally {
        await dir.close().catch(() => undefined)
      }
    }
  } catch (error) {
    signal?.throwIfAborted()
    if (!deadline.aborted) throw error
    return result(
      'Nested project folders were searched only partly (time limit). Skill folders deeper in the project may be missing from this report.',
    )
  }
  return result()
}
