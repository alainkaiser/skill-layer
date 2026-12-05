import {
  Ban,
  Check,
  ChevronRight,
  CircleDashed,
  CircleHelp,
  type LucideIcon,
  Minus,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Path } from '~/components/ui/path'
import { cn } from '~/lib/cn'
import type {
  AuditEntry,
  AuditReport,
  Harness,
  Visibility,
} from '../../../shared/audit'
import { harnesses } from '../../../shared/audit'
import { harnessAbbreviations, harnessNames } from '../../../shared/harnesses'

export const copyLabel = (index: number) =>
  index < 26 ? String.fromCharCode(65 + index) : `#${index + 1}`

const stateIcons: Record<
  Visibility['state'],
  { icon: LucideIcon; label: string; className: string }
> = {
  expected: { icon: Check, label: 'Expected', className: 'text-primary' },
  conditional: {
    icon: CircleDashed,
    label: 'Conditional',
    className: 'text-ring',
  },
  disabled: { icon: Ban, label: 'Disabled', className: 'text-destructive' },
  unknown: {
    icon: CircleHelp,
    label: 'Unknown',
    className: 'text-muted-foreground',
  },
  'not-listed': {
    icon: Minus,
    label: 'Not a documented location',
    className: 'text-control-border',
  },
}

export function ToolState({
  state,
  harness,
}: {
  state: Visibility['state']
  harness: Harness
}) {
  const { icon: Icon, label, className } = stateIcons[state]
  return (
    <span title={`${harnessNames[harness]}: ${label}`} className="inline-flex">
      <Icon
        aria-hidden="true"
        className={cn('size-4', className)}
        strokeWidth={2.25}
      />
      <span className="sr-only">
        {harnessNames[harness]}: {label}
      </span>
    </span>
  )
}

export function StateLegend() {
  return (
    <ul
      aria-label="Discovery states"
      className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs"
    >
      {(
        [
          'expected',
          'conditional',
          'disabled',
          'unknown',
          'not-listed',
        ] as const
      ).map((state) => {
        const { icon: Icon, label, className } = stateIcons[state]
        return (
          <li key={state} className="flex items-center gap-1.5">
            <Icon
              aria-hidden="true"
              className={cn('size-3.5', className)}
              strokeWidth={2.25}
            />
            {label}
          </li>
        )
      })}
    </ul>
  )
}

export function homeOf(report: AuditReport) {
  return report.roots
    .find((root) => root.scope === 'user' && root.location === 'agents')
    ?.path.replace(/\/\.agents\/skills$/, '')
}

export function tilde(report: AuditReport, path: string) {
  const home = homeOf(report)
  return home && (path === home || path.startsWith(`${home}/`))
    ? `~${path.slice(home.length)}`
    : path
}

/** Shortens paths to ~/ or ./ so copies differ visibly by their meaningful part. */
export function pathContext(report: AuditReport) {
  const home = homeOf(report)
  const project = report.projectPath
  return (path: string) => {
    if (project && (path === project || path.startsWith(`${project}/`)))
      return `./${path.slice(project.length + 1)}`
    if (home && (path === home || path.startsWith(`${home}/`)))
      return `~${path.slice(home.length)}`
    return path
  }
}

function differingParts(paths: string[]) {
  if (paths.length < 2) return paths.map((path) => ['', path, ''] as const)
  const split = paths.map((path) => path.split('/'))
  const shortest = Math.min(...split.map((parts) => parts.length))
  let start = 0
  while (
    start < shortest - 1 &&
    split.every((parts) => parts[start] === split[0][start])
  )
    start++
  let end = 0
  while (
    end < shortest - start - 1 &&
    split.every(
      (parts) =>
        parts[parts.length - 1 - end] === split[0][split[0].length - 1 - end],
    )
  )
    end++
  return split.map((parts) => {
    const head = parts.slice(0, start).join('/')
    const middle = parts.slice(start, parts.length - end).join('/')
    const tail = parts.slice(parts.length - end).join('/')
    return [
      head && `${head}/`,
      middle,
      tail && `${middle ? '/' : ''}${tail}`,
    ] as const
  })
}

function folderOf(entry: AuditEntry) {
  return entry.path.replace(/\/SKILL\.md$/i, '')
}

export function CopiesTable({
  report,
  entries,
  name,
  showVersions = false,
}: {
  report: AuditReport
  entries: AuditEntry[]
  name: string
  showVersions?: boolean
}) {
  const shorten = pathContext(report)
  const parts = differingParts(entries.map((entry) => shorten(folderOf(entry))))
  const notes: { label: string; text: string }[] = []
  entries.forEach((entry, index) => {
    const label = entries.length > 1 ? copyLabel(index) : ''
    const add = (text: string) => notes.push({ label, text })
    if (entry.path !== entry.target)
      add(`Links to ${shorten(entry.target.replace(/\/SKILL\.md$/i, ''))}`)
    if (entry.name.toLowerCase() !== name.toLowerCase())
      add(`Declared name: ${entry.name}`)
    if (entry.synced)
      add(
        'Synced from claude.ai. Change it there; a later sync can overwrite local edits.',
      )
    for (const item of entry.visibility) {
      if (item.state === 'not-listed') continue
      const detail = [item.state === 'expected' ? '' : item.reason, item.note]
        .filter(Boolean)
        .join(' · ')
      if (detail) add(`${harnessNames[item.harness]}: ${detail}`)
    }
  })
  return (
    <div className="min-w-0">
      <table className="w-full table-fixed border-collapse text-sm sm:text-xs">
        <thead className="text-muted-foreground">
          <tr>
            {entries.length > 1 && (
              <th scope="col" className="w-6 pb-1.5 text-left font-medium">
                <span className="sr-only">Copy</span>
              </th>
            )}
            <th scope="col" className="pb-1.5 text-left font-medium">
              Folder
            </th>
            {showVersions && (
              <th
                scope="col"
                className="w-8 pb-1.5 text-left font-medium sm:w-16"
              >
                <abbr
                  title="SKILL.md variant"
                  className="no-underline sm:hidden"
                >
                  Var
                </abbr>
                <span className="max-sm:hidden">Variant</span>
              </th>
            )}
            {harnesses.map((harness) => (
              <th
                key={harness}
                scope="col"
                className="w-8 pb-1.5 text-center font-medium sm:w-20"
              >
                <abbr
                  title={harnessNames[harness]}
                  className="no-underline sm:hidden"
                >
                  {harnessAbbreviations[harness]}
                </abbr>
                <span className="max-sm:hidden">{harnessNames[harness]}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border border-border border-y">
          {entries.map((entry, index) => {
            const [head, middle, tail] = parts[index]
            return (
              <tr key={entry.id} className="align-top">
                {entries.length > 1 && (
                  <th
                    scope="row"
                    className="py-2 text-left font-semibold tabular-nums"
                  >
                    {copyLabel(index)}
                  </th>
                )}
                <td className="py-2 pr-3">
                  <span className="wrap-anywhere font-mono">
                    <span className="text-muted-foreground">
                      <Path value={head} />
                    </span>
                    <span className="font-medium text-foreground">
                      <Path value={middle} />
                    </span>
                    <span className="text-muted-foreground">
                      <Path value={tail} />
                    </span>
                  </span>
                </td>
                {showVersions && (
                  <td className="py-2 text-muted-foreground tabular-nums">
                    #{entry.contentGroup}
                  </td>
                )}
                {entry.visibility.map((item) => (
                  <td key={item.harness} className="py-2 text-center">
                    <ToolState state={item.state} harness={item.harness} />
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
      {notes.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-muted-foreground text-sm sm:text-xs">
          {notes.map((note) => (
            <li key={`${note.label}:${note.text}`} className="text-pretty">
              {note.label && (
                <span className="mr-1.5 font-semibold text-foreground">
                  {note.label}
                </span>
              )}
              {note.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function Disclosure({
  summary,
  meta,
  open,
  className,
  children,
}: {
  summary: ReactNode
  meta?: ReactNode
  open?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <details open={open} className={cn('group/disclosure', className)}>
      <summary className="focus-ring flex cursor-pointer list-none items-start gap-2 rounded-sm py-3 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden="true"
          className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none sm:mt-0.5 [details[open]>summary>&]:rotate-90"
        />
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="min-w-0 flex-1">{summary}</span>
          {meta && (
            <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
              {meta}
            </span>
          )}
        </span>
      </summary>
      <div className="pb-4 pl-6">{children}</div>
    </details>
  )
}
