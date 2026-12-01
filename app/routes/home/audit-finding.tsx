import { GitCompareArrows } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'
import { Path } from '~/components/ui/path'
import { compareSkillCopies } from '~/lib/api'
import { cn } from '~/lib/cn'
import type {
  AuditEntry,
  AuditFinding,
  AuditReport,
  CompareFile,
  CompareResult,
  Harness,
} from '../../../shared/audit'
import { harnesses } from '../../../shared/audit'
import {
  describeState,
  findingPrompt,
  formatBytes,
} from '../../../shared/fix-prompt'
import {
  harnessNames,
  nameResolution,
  visibleTo,
} from '../../../shared/harnesses'
import { CopiesTable, copyLabel, Disclosure } from './audit-display'
import { CopyPrompt } from './copy-prompt'

const findingDescriptions: Record<AuditFinding['kind'], string> = {
  conflict:
    'Same name, different SKILL.md. Copies with the same variant number are identical; the numbers don’t say which copy is newer or preferred.',
  matching:
    'Separate files with the same name and identical SKILL.md. Compare copies to check scripts, references and assets too.',
  shared:
    'These paths reach the same SKILL.md through folder links, file links or hardlinks. Sharing is normal and needs no cleanup.',
  'claude-precedence':
    'Claude Code documents enterprise over personal over project for skills sharing a folder name, and local skills over skills synced from claude.ai. Copy A is expected to run as /name; check /skills in the session you use.',
}

const areaLabels: Record<CompareFile['area'], string> = {
  definition: 'Definition',
  scripts: 'Scripts',
  references: 'References',
  assets: 'Assets',
  other: 'Other files',
}

function comparisonSummary(result: CompareResult, kind: AuditFinding['kind']) {
  if (result.copies.every((copy) => copy.status === 'unreadable'))
    return 'The folders could not be read.'
  const complete = result.copies.every((copy) => copy.status === 'complete')
  const groups = new Set(result.copies.map((copy) => copy.packageGroup))
  if (complete && groups.size === 1)
    return result.copies.every((copy, index) => !index || copy.sameFolderAs)
      ? 'These locations reach the same folder.'
      : `The complete folders are identical: ${result.identicalFiles} ${result.identicalFiles === 1 ? 'file' : 'files'}.`
  const differing = `${result.differences.length} ${result.differences.length === 1 ? 'file differs' : 'files differ'}`
  const definition =
    kind === 'matching' || kind === 'shared'
      ? 'SKILL.md matches; '
      : result.definitionBody === 'unknown'
        ? ''
        : `SKILL.md differs (${[...result.definitionFields, ...(result.definitionBody === 'different' ? ['body'] : [])].join(', ') || 'formatting'}); `
  return `${definition}${differing}${complete ? '.' : ', and some files were not compared.'}`
}

function agreementPatterns(result: CompareResult) {
  const patterns = new Map<string, number>()
  for (const file of result.differences) {
    const groups = new Map<string, string[]>()
    file.states.forEach((state, index) => {
      const key = state ? `${state.type}:${state.variant}` : 'absent'
      groups.set(key, [...(groups.get(key) ?? []), result.copies[index].label])
    })
    const missing = groups.get('absent') ?? []
    groups.delete('absent')
    const sets = [...groups.values()]
    const matching = sets.filter((labels) => labels.length > 1)
    const alone = sets.filter((labels) => labels.length === 1).flat()
    const pattern = [
      ...matching.map((labels) => labels.join(' = ')),
      ...(matching.length && alone.length
        ? [`${alone.join(', ')} ${alone.length === 1 ? 'differs' : 'differ'}`]
        : []),
      ...(!matching.length && alone.length > 1
        ? ['All present copies differ']
        : []),
      ...(!matching.length && alone.length === 1
        ? [`Only in ${alone[0]}`]
        : []),
      ...(missing.length && (matching.length || alone.length !== 1)
        ? [
            `${missing.join(', ')} ${missing.length === 1 ? 'lacks' : 'lack'} it`,
          ]
        : []),
    ].join(', ')
    patterns.set(pattern, (patterns.get(pattern) ?? 0) + 1)
  }
  return [...patterns].sort((a, b) => b[1] - a[1])
}

function chipState(state: CompareFile['states'][number]) {
  if (!state) return 'absent'
  if (state.type === 'file')
    return `v${state.variant} · ${formatBytes(state.bytes ?? 0)}${state.lines === null ? '' : ` · ${state.lines} ${state.lines === 1 ? 'line' : 'lines'}`}`
  return describeState(state)
}

const previewRows = 12

function ComparePanel({
  result,
  kind,
}: {
  result: CompareResult
  kind: AuditFinding['kind']
}) {
  const [showAll, setShowAll] = useState(false)
  const shown = showAll
    ? result.differences
    : result.differences.slice(0, previewRows)
  const areas = new Set(result.differences.map((file) => file.area))
  const patterns = agreementPatterns(result)
  return (
    <section
      aria-label={`Folder comparison for ${result.name}`}
      className="space-y-3 rounded-lg border border-border bg-canvas/40 p-3 sm:p-4"
    >
      <div>
        <p className="font-medium">{comparisonSummary(result, kind)}</p>
        {patterns.length > 0 && (
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-muted-foreground text-sm tabular-nums sm:text-xs">
            {patterns.map(([pattern, count]) => (
              <li key={pattern}>
                <span className="font-medium text-foreground">{pattern}</span>{' '}
                in {count} {count === 1 ? 'file' : 'files'}
              </li>
            ))}
          </ul>
        )}
      </div>
      <ul className="space-y-1" aria-label="Compared copies">
        {result.copies.map((copy) => (
          <li key={copy.entryId} className="flex min-w-0 gap-2.5">
            <span className="w-4 shrink-0 font-semibold">{copy.label}</span>
            <p className="min-w-0 flex-1 text-muted-foreground tabular-nums">
              {copy.status === 'unreadable'
                ? 'Could not be read'
                : `${copy.files} ${copy.files === 1 ? 'file' : 'files'} · ${formatBytes(copy.bytes)}${copy.sameFolderAs ? ` · same folder as ${copy.sameFolderAs}` : copy.packageGroup ? ` · folder version ${copy.packageGroup}` : ''}${copy.status === 'partial' ? ' · incomplete' : ''}`}
              {copy.notes.map((note) => (
                <span key={note} className="block text-destructive">
                  {note}
                </span>
              ))}
            </p>
          </li>
        ))}
      </ul>
      {result.differences.length > 0 && (
        <ul
          className="divide-y divide-border border-border border-y"
          aria-label="Differing files"
        >
          {shown.map((file, index) => (
            <li key={file.path} className="py-2">
              {areas.size > 1 &&
                (index === 0 || shown[index - 1].area !== file.area) && (
                  <p className="mb-1 font-medium text-muted-foreground text-xs">
                    {areaLabels[file.area]}
                  </p>
                )}
              <p className="wrap-anywhere font-mono text-sm sm:text-xs">
                <Path value={file.path} />
              </p>
              <ul
                aria-label={`Copies of ${file.path}`}
                className="mt-1.5 flex flex-wrap gap-1.5 text-sm tabular-nums sm:text-xs"
              >
                {file.states.map((state, copy) => (
                  <li
                    key={result.copies[copy].entryId}
                    className={cn(
                      'inline-flex max-w-full items-baseline gap-1.5 rounded-md border px-2 py-0.5',
                      state
                        ? 'border-border bg-background'
                        : 'border-control-border/50 border-dashed text-muted-foreground',
                    )}
                  >
                    <span className="font-semibold">
                      {result.copies[copy].label}
                    </span>
                    <span className="wrap-anywhere">{chipState(state)}</span>
                    {state?.type === 'file' && (
                      <span className="sr-only">, sha256 {state.digest}</span>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {result.differences.length > previewRows && (
        <Button
          size="small"
          variant="ghost"
          aria-expanded={showAll}
          onClick={() => setShowAll(!showAll)}
        >
          {showAll
            ? 'Show fewer files'
            : `Show all ${result.differences.length} files`}
        </Button>
      )}
      <p className="text-muted-foreground text-sm sm:text-xs">
        {result.identicalFiles} identical{' '}
        {result.identicalFiles === 1 ? 'file' : 'files'} not listed. Versions
        are numbered per file in copy order and don’t say which is newer.{' '}
        {result.notes.join(' ')}
      </p>
    </section>
  )
}

const kindLabels: Partial<Record<AuditFinding['kind'], string>> = {
  'claude-precedence': 'Claude Code order',
}

const undocumentedChoice = new Set<Harness>(['grok-build', 'grok-build-cli'])

function whoReadsWhat(locations: AuditEntry[]) {
  const groups: { names: string[]; labels: string[]; undocumented: boolean }[] =
    []
  for (const harness of harnesses) {
    const labels = locations.flatMap((entry, index) =>
      visibleTo(entry, harness) ? [copyLabel(index)] : [],
    )
    if (!labels.length) continue
    const undocumented = labels.length > 1 && undocumentedChoice.has(harness)
    const same = groups.find(
      (group) =>
        group.labels.join() === labels.join() &&
        group.undocumented === undocumented,
    )
    if (same) same.names.push(harnessNames[harness])
    else groups.push({ names: [harnessNames[harness]], labels, undocumented })
  }
  return groups.map(({ names, labels, undocumented }) => {
    const who = names.join(' and ')
    if (labels.length === 1)
      return `${who} ${names.length > 1 ? 'read' : 'reads'} ${labels[0]}`
    const choice =
      labels.length === 2
        ? `${labels[0]} or ${labels[1]}`
        : `any of ${labels.slice(0, -1).join(', ')} or ${labels.at(-1)}`
    return `${who} may load ${choice}${undocumented ? `; ${names.length > 1 ? 'their' : 'its'} docs don’t say which` : ''}`
  })
}

export function Finding({
  finding,
  report,
  defaultOpen = false,
}: {
  finding: AuditFinding
  report: AuditReport
  defaultOpen?: boolean
}) {
  const [comparison, setComparison] = useState<CompareResult | null>(null)
  const [comparisonOpen, setComparisonOpen] = useState(false)
  // Remounts the copy action when new evidence changes the prompt.
  const [comparisons, setComparisons] = useState(0)
  const [comparing, setComparing] = useState(false)
  const [error, setError] = useState('')
  const requestRef = useRef<AbortController | null>(null)
  useEffect(() => () => requestRef.current?.abort(), [])
  const locations = finding.entryIds
    .map((id) => report.entries.find((entry) => entry.id === id))
    .filter((entry): entry is AuditEntry => !!entry)
  const sameFolder = new Set(locations.map((entry) => entry.folder)).size === 1
  const comparable = !sameFolder && locations.length <= 16
  const actionable = finding.kind !== 'shared'
  const resolution =
    finding.kind === 'conflict' || finding.kind === 'matching'
      ? nameResolution(finding, report.entries)
      : []
  const versions = new Set(locations.map((entry) => entry.contentGroup)).size
  const notes =
    finding.kind === 'conflict'
      ? resolution.filter((item) => !undocumentedChoice.has(item.harness))
      : resolution
  async function compare() {
    if (comparing) return
    const controller = new AbortController()
    requestRef.current = controller
    setComparing(true)
    setError('')
    try {
      const result = await compareSkillCopies(
        report.id,
        finding.entryIds,
        controller.signal,
      )
      if (!controller.signal.aborted) {
        setComparison(result)
        setComparisonOpen(true)
        setComparisons((count) => count + 1)
      }
    } catch (error) {
      if (!controller.signal.aborted)
        setError(
          error instanceof Error
            ? error.message
            : 'The comparison could not finish. Try again.',
        )
    } finally {
      if (!controller.signal.aborted) setComparing(false)
    }
  }
  return (
    <Disclosure
      open={defaultOpen}
      className="border-border border-b last:border-b-0"
      summary={
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="wrap-anywhere font-medium">{finding.name}</span>
          {kindLabels[finding.kind] && (
            <span className="text-muted-foreground text-xs">
              {kindLabels[finding.kind]}
            </span>
          )}
        </span>
      }
      meta={`${locations.length} copies${finding.kind === 'conflict' && versions < locations.length ? ` · ${versions} variants` : ''}`}
    >
      <div className="space-y-3">
        {finding.kind === 'conflict' && (
          <p className="max-w-[64ch] text-pretty font-medium">
            {whoReadsWhat(locations).join('. ')}.
          </p>
        )}
        <p className="max-w-[64ch] text-muted-foreground">
          {finding.kind === 'conflict' && versions === locations.length
            ? 'Same name, a different SKILL.md in every copy.'
            : findingDescriptions[finding.kind]}
          {finding.kind === 'shared' &&
            !sameFolder &&
            ' The folders around it are separate, so supporting files can still differ.'}
        </p>
        <CopiesTable
          report={report}
          entries={locations}
          name={finding.name}
          showVersions={
            (finding.kind === 'conflict' && versions < locations.length) ||
            finding.kind === 'claude-precedence'
          }
        />
        {notes.length > 0 && (
          <ul className="max-w-[64ch] space-y-1">
            {notes.map((item) => (
              <li key={item.harness} className="text-pretty">
                <span className="font-medium">
                  {harnessNames[item.harness]}:
                </span>{' '}
                <span className="text-muted-foreground">{item.note}</span>
              </li>
            ))}
          </ul>
        )}
        {(comparable || actionable) && (
          <div className="flex flex-wrap items-center gap-2">
            {comparable && (
              <Button
                size="small"
                onClick={() =>
                  comparison ? setComparisonOpen(!comparisonOpen) : compare()
                }
                disabled={comparing}
                focusableWhenDisabled
                aria-expanded={comparison ? comparisonOpen : undefined}
              >
                <GitCompareArrows aria-hidden="true" />
                <span aria-live="polite">
                  {comparing
                    ? 'Comparing…'
                    : comparisonOpen
                      ? 'Hide comparison'
                      : comparison
                        ? 'Show comparison'
                        : 'Compare copies'}
                </span>
              </Button>
            )}
            {comparison && comparisonOpen && (
              <Button
                size="small"
                variant="ghost"
                onClick={compare}
                disabled={comparing}
              >
                Compare again
              </Button>
            )}
            {actionable && (
              <CopyPrompt
                key={comparisons}
                prompt={() => findingPrompt(report, finding, comparison)}
              />
            )}
            {error && (
              <p role="alert" className="w-full text-destructive">
                {error}
              </p>
            )}
          </div>
        )}
        {comparison && comparisonOpen && (
          <ComparePanel result={comparison} kind={finding.kind} />
        )}
      </div>
    </Disclosure>
  )
}
