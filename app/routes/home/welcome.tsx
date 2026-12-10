import {
  ArrowUpRight,
  Bookmark,
  Check,
  ClipboardCopy,
  Folder,
  Inbox,
  Link2,
  RotateCcw,
} from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'
import { Path } from '~/components/ui/path'
import { Wordmark } from '~/components/ui/wordmark'
import { cn } from '~/lib/cn'
import {
  linkedCollectionData,
  readCollectionLink,
} from '../../../shared/collection-link'

export const pendingCollectionKey = 'skill-layer:pending-collection'

const repository = 'https://github.com/alainkaiser/skill-layer'
const skillsCli = 'https://github.com/vercel-labs/skills'

function GitHubMark() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  )
}

function SignIn({ placement }: { placement: 'header' | 'hero' }) {
  const header = placement === 'header'
  const [pending, setPending] = useState(false)
  useEffect(() => {
    const reset = () => setPending(false)
    window.addEventListener('pageshow', reset)
    return () => window.removeEventListener('pageshow', reset)
  }, [])
  return (
    <form
      method="post"
      action="/auth/login"
      onSubmit={(event) => {
        if (pending) event.preventDefault()
        else setPending(true)
      }}
    >
      <Button
        type="submit"
        variant={header ? 'secondary' : 'primary'}
        aria-busy={pending || undefined}
        className={cn(
          'rounded-full',
          header
            ? 'header-cta h-9 border-foreground/15 bg-transparent px-4 hover:bg-muted'
            : 'h-10 px-4 text-[15px] shadow-[0_8px_24px_-10px_rgb(244_242_238/0.35)] sm:h-11 sm:px-5',
        )}
      >
        {!header && <GitHubMark />}
        {pending
          ? 'Opening GitHub…'
          : header
            ? 'Sign in'
            : 'Continue with GitHub'}
      </Button>
    </form>
  )
}

function AuditLink() {
  return (
    <a
      href="#audit"
      className="touch-target focus-ring inline-flex h-10 items-center rounded-full border border-foreground/15 px-4 font-medium text-[15px] transition-colors duration-150 hover:bg-muted sm:h-11 sm:px-5"
    >
      <span className="sm:hidden">Local audit</span>
      <span className="max-sm:hidden">How to run the audit</span>
    </a>
  )
}

export function CopyCommand({ command }: { command: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const commandRef = useRef<HTMLSpanElement>(null)
  return (
    <div className="inline-flex max-w-full flex-col items-start">
      <div className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-code py-1 pr-1 pl-4 font-mono text-sm">
        <span className="wrap-anywhere min-w-0">
          <span
            aria-hidden="true"
            className="select-none text-muted-foreground"
          >
            ${' '}
          </span>
          <span ref={commandRef}>{command}</span>
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="rounded-full"
          aria-label={`Copy ${command}`}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(command)
              setState('copied')
              setTimeout(() => setState('idle'), 1800)
            } catch {
              setState('failed')
              if (commandRef.current)
                getSelection()?.selectAllChildren(commandRef.current)
            }
          }}
        >
          {state === 'copied' ? (
            <Check aria-hidden="true" className="text-accent-foreground" />
          ) : (
            <ClipboardCopy aria-hidden="true" />
          )}
        </Button>
      </div>
      <p
        aria-live="polite"
        className={cn(
          'text-[13px] text-muted-foreground',
          state === 'failed' ? 'mt-2 w-0 min-w-full' : 'sr-only',
        )}
      >
        {state === 'copied'
          ? 'Copied'
          : state === 'failed'
            ? 'Clipboard access is unavailable. The command is selected, so copy it with your keyboard.'
            : ''}
      </p>
    </div>
  )
}

const terminalTones = {
  muted: 'text-muted-foreground',
  strong: 'font-semibold text-foreground',
  caution: 'text-caution',
}

type TerminalLine = {
  indent: number
  parts: [string, keyof typeof terminalTones | null][]
}

const terminalLines: TerminalLine[] = [
  {
    indent: 0,
    parts: [
      ['$ ', 'muted'],
      ['npx skill-layer audit', null],
    ],
  },
  {
    indent: 0,
    parts: [
      ['Skill Layer audit', 'strong'],
      [' · ', null],
      ['1 skill name to review', 'caution'],
    ],
  },
  {
    indent: 0,
    parts: [['6 skill locations · user folders and ~/code/shop', 'muted']],
  },
  { indent: 0, parts: [] },
  ...(
    [
      ['Claude Code', '2 skills · 2 expected locations'],
      ['Codex', '3 skills · 3 expected locations'],
      ['Grok Build', '4 skills · 5 expected locations'],
      ['Grok Build CLI', '4 skills · 5 expected locations'],
    ] as const
  ).map(
    ([tool, summary]): TerminalLine => ({
      indent: 2,
      parts: [
        [tool.padEnd(16), null],
        [summary, 'muted'],
      ],
    }),
  ),
  { indent: 0, parts: [] },
  { indent: 0, parts: [['Different definitions (1)', 'strong']] },
  { indent: 2, parts: [['deploy', null]] },
  { indent: 4, parts: [['~/.agents/skills/deploy/SKILL.md', null]] },
  {
    indent: 6,
    parts: [['read by Codex, Grok Build, Grok Build CLI', 'muted']],
  },
  { indent: 4, parts: [['~/code/shop/.claude/skills/deploy/SKILL.md', null]] },
  {
    indent: 6,
    parts: [['read by Claude Code, Grok Build, Grok Build CLI', 'muted']],
  },
  { indent: 4, parts: [['Grok Build: 2 copies may be found.', 'caution']] },
  {
    indent: 4,
    parts: [['Grok Build CLI: 2 copies may be found.', 'caution']],
  },
]

export function AuditPreview({ className }: { className?: string }) {
  return (
    <figure
      className={cn(
        'overflow-hidden rounded-[1.25rem] bg-code shadow-stage ring-1 ring-border',
        className,
      )}
    >
      <figcaption className="sr-only">
        Example terminal output of skill-layer audit, listing one skill with
        different definitions in two folders.
      </figcaption>
      <div
        aria-hidden="true"
        className="flex h-10 items-center justify-between border-border border-b px-5 text-[11px] text-muted-foreground"
      >
        <span className="font-mono">~/code/shop</span>
        <span>Example output</span>
      </div>
      <pre className="overflow-x-auto p-5 font-mono text-[12px] text-foreground/90 leading-[1.7] [scrollbar-width:thin] sm:p-6 sm:text-[12.5px]">
        {terminalLines.map(({ indent, parts }, index) => (
          <span
            key={parts.map(([text]) => text).join('') || `blank-${index}`}
            className="block min-h-[1.7em] whitespace-pre-wrap break-words sm:whitespace-pre"
            style={{ paddingLeft: `${indent}ch` }}
          >
            {parts.map(([text, tone]) => (
              <span
                key={text}
                className={tone ? terminalTones[tone] : undefined}
              >
                {text.includes('/') && !text.includes(' ') ? (
                  <Path value={text} />
                ) : (
                  text
                )}
              </span>
            ))}
          </span>
        ))}
      </pre>
    </figure>
  )
}

type StageSkill = { name: string; source: string }

const frontendSkills: StageSkill[] = [
  {
    name: 'frontend-design',
    source: 'anthropics/skills/skills/frontend-design',
  },
  { name: 'canvas-design', source: 'anthropics/skills/skills/canvas-design' },
]
const pastedSkill: StageSkill = {
  name: 'ui-sdk',
  source: 'vercel-labs/ui/packages/core/skills/ui-sdk',
}
const pastedLink = 'https://skills.sh/vercel-labs/ui/ui-sdk'
const stageSkills = [...frontendSkills, pastedSkill]
const stageCommands = stageSkills.map(
  (skill) => `npx skills add ${skill.source} --skill ${skill.name}`,
)

type StageFrame = {
  typed: number
  saving: boolean
  arrived: boolean
  checked: number
  commands: boolean
  wait: number
}

const idle: StageFrame = {
  typed: 0,
  saving: false,
  arrived: false,
  checked: 0,
  commands: false,
  wait: 0,
}

const stageFrames: StageFrame[] = [
  idle,
  ...Array.from(pastedLink, (_, index) => ({
    ...idle,
    typed: index + 1,
    wait: index ? 42 : 700,
  })),
  { ...idle, typed: pastedLink.length, saving: true, wait: 380 },
  { ...idle, arrived: true, wait: 520 },
  ...[1, 2, 3].map((checked) => ({
    ...idle,
    arrived: true,
    checked,
    wait: checked === 1 ? 420 : 300,
  })),
  { ...idle, arrived: true, checked: 3, commands: true, wait: 420 },
]
const lastFrame = stageFrames.length - 1

function useStage(target: React.RefObject<HTMLElement | null>) {
  const [index, setIndex] = useState(0)
  const [runs, setRuns] = useState(0)
  const [animated, setAnimated] = useState(false)
  const [played, setPlayed] = useState(false)
  useEffect(() => {
    const element = target.current
    if (!element) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setIndex(lastFrame)
      return
    }
    setAnimated(true)
    const timers: number[] = []
    const play = () => {
      setIndex(0)
      let at = 0
      for (const [next, frame] of stageFrames.entries()) {
        if (!next) continue
        at += frame.wait
        timers.push(window.setTimeout(() => setIndex(next), at))
      }
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        observer.disconnect()
        play()
      },
      { threshold: 0.2 },
    )
    if (runs) play()
    else observer.observe(element)
    return () => {
      observer.disconnect()
      for (const timer of timers) window.clearTimeout(timer)
    }
  }, [target, runs])
  useEffect(() => {
    if (index === lastFrame) setPlayed(true)
  }, [index])
  return {
    frame: stageFrames[index] ?? idle,
    animated,
    canReplay: animated && played,
    replay: () => setRuns((count) => count + 1),
  }
}

function StageNavItem({
  icon,
  label,
  count,
  current = false,
}: {
  icon: ReactNode
  label: string
  count: number
  current?: boolean
}) {
  return (
    <li
      className={cn(
        'flex h-8 items-center gap-2.5 rounded-lg px-2.5 [&_svg]:size-3.5 [&_svg]:shrink-0',
        current ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
      )}
    >
      {icon}
      <span className="flex-1 truncate">{label}</span>
      <span className="text-[11px] tabular-nums">{count}</span>
    </li>
  )
}

function StageCheck({ checked }: { checked: boolean }) {
  return (
    <span
      className={cn(
        'flex size-4 shrink-0 items-center justify-center rounded-sm border transition-[background-color,border-color,color] duration-200',
        checked
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-control-border text-transparent',
      )}
    >
      <Check className="size-3" strokeWidth={3} />
    </span>
  )
}

function LibraryStage() {
  const stageRef = useRef<HTMLElement>(null)
  const { frame, animated, canReplay, replay } = useStage(stageRef)
  const typed = pastedLink.slice(0, frame.typed)
  const typing = frame.typed > 0
  const saving = frame.saving
  const hasArrived = frame.arrived
  const checkedCount = frame.checked
  const showCommands = frame.commands
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle')
  const commandsRef = useRef<HTMLPreElement>(null)

  return (
    <figure ref={stageRef} className="stage">
      <div className="overflow-hidden rounded-[1.25rem] bg-background shadow-stage ring-1 ring-border">
        <div className="grid md:grid-cols-[13.5rem_minmax(0,1fr)] xl:grid-cols-[13.5rem_minmax(0,1fr)_minmax(0,29rem)]">
          <div
            aria-hidden="true"
            className="hidden border-border border-r bg-canvas/50 p-3 text-[13px] md:block"
          >
            <Wordmark className="block px-2.5 pt-1.5 pb-5 text-[15px]" />
            <ul className="space-y-0.5">
              <StageNavItem
                icon={<Bookmark />}
                label="All skills"
                count={hasArrived ? 9 : 8}
              />
              <StageNavItem icon={<Inbox />} label="Unsorted" count={1} />
            </ul>
            <p className="mt-5 mb-1.5 px-2.5 text-[11px] text-muted-foreground">
              Collections
            </p>
            <ul className="space-y-0.5">
              <StageNavItem
                icon={<Folder />}
                label="Frontend work"
                count={hasArrived ? 3 : 2}
                current
              />
              <StageNavItem icon={<Folder />} label="Documents" count={3} />
              <StageNavItem
                icon={<Folder />}
                label="Agent building"
                count={2}
              />
            </ul>
          </div>

          <div className="flex min-w-0 flex-col p-4 sm:p-6">
            <div className="flex items-baseline justify-between gap-4">
              <p className="font-medium text-[17px] tracking-[-0.01em]">
                Frontend work
              </p>
              <p className="text-[12px] text-muted-foreground tabular-nums">
                {hasArrived ? 3 : 2} skills
              </p>
            </div>
            <div
              aria-hidden="true"
              className={cn(
                'mt-4 flex h-11 items-center gap-2.5 rounded-xl border bg-code px-3.5 font-mono text-[12.5px] transition-colors duration-200',
                typing ? 'border-ring/60' : 'border-border',
              )}
            >
              <Link2 className="size-3.5 shrink-0 text-muted-foreground" />
              {typing ? (
                <span
                  className={cn(
                    'flex min-w-0 flex-1 justify-end overflow-hidden',
                    saving && 'opacity-60',
                  )}
                >
                  <span className="min-w-full shrink-0 whitespace-nowrap">
                    {typed}
                    {!saving && <span className="stage-caret" />}
                  </span>
                </span>
              ) : (
                <span className="truncate font-sans text-[13px] text-muted-foreground">
                  Paste a skills.sh link, GitHub link, or npx skills add
                  command…
                </span>
              )}
              {saving && (
                <span className="ml-auto shrink-0 font-sans text-[12px] text-muted-foreground">
                  Saving…
                </span>
              )}
            </div>
            <ul className="mt-3">
              {stageSkills.map((skill, index) => (
                <li
                  key={skill.name}
                  aria-hidden={skill === pastedSkill && !hasArrived}
                  className={cn(
                    '-mx-3 flex items-center gap-3.5 border-border not-first:border-t px-3 py-3.5 transition-colors duration-200',
                    index < checkedCount && 'bg-accent',
                    skill === pastedSkill &&
                      (hasArrived ? 'stage-arrive' : 'invisible'),
                  )}
                >
                  <StageCheck checked={index < checkedCount} />
                  <span className="min-w-0">
                    <span className="block font-medium text-[14px]">
                      {skill.name}
                    </span>
                    <span className="block truncate font-mono text-[12px] text-muted-foreground">
                      {skill.source}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex min-w-0 flex-col border-border border-t bg-code/60 p-4 sm:p-6 md:col-span-2 xl:col-span-1 xl:border-t-0 xl:border-l">
            <div className="flex items-center justify-between gap-3">
              <p className="font-medium text-[14px]">Install commands</p>
              <Button
                variant="secondary"
                size="small"
                className="rounded-full border-border bg-transparent hover:bg-muted"
                disabled={!showCommands}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      stageCommands.join('\n'),
                    )
                    setCopy('copied')
                    setTimeout(() => setCopy('idle'), 1800)
                  } catch {
                    setCopy('failed')
                    if (commandsRef.current)
                      getSelection()?.selectAllChildren(commandsRef.current)
                  }
                }}
              >
                {copy === 'copied' ? (
                  <Check
                    aria-hidden="true"
                    className="text-accent-foreground"
                  />
                ) : (
                  <ClipboardCopy aria-hidden="true" />
                )}
                {copy === 'copied' ? 'Copied' : 'Copy commands'}
              </Button>
            </div>
            <p aria-live="polite" className="text-[13px] text-muted-foreground">
              {copy === 'failed' && (
                <span className="mt-2 block">
                  Clipboard access is unavailable. The commands are selected, so
                  copy them with your keyboard.
                </span>
              )}
            </p>
            {showCommands ? (
              <pre
                ref={commandsRef}
                className="stage-commands mt-4 min-h-[8.25rem] whitespace-normal font-mono text-[11.5px] text-foreground/90 leading-[1.8]"
              >
                {stageSkills.map((skill) => (
                  <span
                    key={skill.name}
                    className="block pl-[2ch] -indent-[2ch]"
                  >
                    <span className="whitespace-nowrap">npx skills add</span>{' '}
                    <Path value={skill.source} />{' '}
                    <span className="whitespace-nowrap">
                      --skill {skill.name}
                    </span>
                  </span>
                ))}
              </pre>
            ) : (
              <p className="mt-4 min-h-[8.25rem] text-[13px] text-muted-foreground">
                {checkedCount
                  ? `${checkedCount} ${checkedCount === 1 ? 'skill' : 'skills'} selected`
                  : 'Select skills to copy their install commands.'}
              </p>
            )}
          </div>
        </div>
      </div>
      <figcaption className="mt-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-[13px]">
        <span>
          Save a skill from a link.{' '}
          <span className="text-muted-foreground">
            Select skills to copy their install commands.
          </span>
        </span>
        <span className="ml-auto flex items-center gap-3 text-muted-foreground">
          {animated && (
            <button
              type="button"
              onClick={replay}
              disabled={!canReplay}
              aria-hidden={!canReplay}
              className={cn(
                'touch-target focus-ring inline-flex items-center gap-1.5 rounded-sm text-foreground transition-colors duration-150 hover:text-accent-foreground',
                !canReplay && 'invisible',
              )}
            >
              <RotateCcw aria-hidden="true" className="size-3.5" />
              Replay
            </button>
          )}
          Example library
        </span>
      </figcaption>
    </figure>
  )
}

function Rule() {
  return <div aria-hidden="true" className="tick-rule" />
}

function Section({
  id,
  children,
  className,
}: {
  id?: string
  children: ReactNode
  className?: string
}) {
  return (
    <section
      id={id}
      className={cn(
        'site-container mx-auto -scroll-mt-16 pt-28 sm:-scroll-mt-24 sm:pt-36',
        className,
      )}
    >
      <Rule />
      {children}
    </section>
  )
}

const sections = [
  { href: '#library', label: 'Library' },
  { href: '#audit', label: 'Audit' },
]

const pasteFormats = [
  'https://github.com/anthropics/skills/tree/main/skills/frontend-design',
  pastedLink,
  'npx skills add vercel-labs/skills --skill find-skills',
]

function HowCell({
  title,
  children,
  visual,
}: {
  title: string
  children: ReactNode
  visual: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col gap-8 border-border p-6 max-lg:not-first:border-t sm:p-8 lg:not-first:border-l">
      <div>
        <h3 className="font-medium text-[17px] tracking-[-0.01em]">{title}</h3>
        <p className="mt-2 max-w-[52ch] text-[15px] text-muted-foreground leading-6">
          {children}
        </p>
      </div>
      <div className="mt-auto">{visual}</div>
    </div>
  )
}

export function Welcome({
  notice,
  origin,
}: {
  notice: string | null
  origin: string
}) {
  const [shared, setShared] = useState<
    { name: string; count: number } | { error: string } | null
  >(null)
  useEffect(() => {
    let latest = 0
    const open = (data: string) => {
      const run = ++latest
      readCollectionLink(data).then(
        (collection) => {
          if (run !== latest) return
          sessionStorage.setItem(pendingCollectionKey, data)
          setShared({ name: collection.name, count: collection.skills.length })
        },
        (error: unknown) => {
          if (run !== latest) return
          sessionStorage.removeItem(pendingCollectionKey)
          setShared({
            error:
              error instanceof Error
                ? error.message
                : 'This collection link could not be opened.',
          })
        },
      )
    }
    const pending =
      linkedCollectionData(window.location.hash) ??
      sessionStorage.getItem(pendingCollectionKey)
    if (pending) open(pending)
    const onHashChange = () => {
      const data = linkedCollectionData(window.location.hash)
      if (data) open(data)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => {
      latest = -1
      window.removeEventListener('hashchange', onHashChange)
    }
  }, [])
  return (
    <div className="welcome min-h-dvh bg-canvas">
      <header className="site-header sticky top-0 z-30">
        <div className="site-container mx-auto flex h-16 items-center justify-between gap-4">
          <a href="/" className="focus-ring rounded-sm">
            <Wordmark className="text-[19px]" />
          </a>
          <nav aria-label="Site" className="flex items-center gap-1 sm:gap-2">
            {sections.map((section) => (
              <a
                key={section.href}
                href={section.href}
                className="touch-target focus-ring inline-flex h-9 items-center rounded-full px-3 font-medium text-muted-foreground text-sm transition-colors duration-150 hover:text-foreground max-md:hidden"
              >
                {section.label}
              </a>
            ))}
            <a
              href={repository}
              className="touch-target focus-ring inline-flex h-9 items-center gap-2 rounded-full px-3 font-medium text-muted-foreground text-sm transition-colors duration-150 hover:text-foreground [&_svg]:size-4"
            >
              <GitHubMark />
              <span className="max-sm:sr-only">Source</span>
            </a>
            <SignIn placement="header" />
          </nav>
        </div>
      </header>

      <main>
        <section className="site-container mx-auto pt-10 sm:pt-24 lg:pt-28">
          <div className="grid gap-x-16 gap-y-4 sm:gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
            <h1 className="max-w-[14ch] text-balance font-[520] text-[2.75rem] leading-[1.02] tracking-[-0.03em] sm:text-[4rem] lg:text-[4.5rem]">
              Save the agent skills you find
            </h1>
            <p className="max-w-[46ch] text-[17px] text-muted-foreground leading-[1.6] lg:pt-3">
              <span className="text-foreground">
                I kept finding great skills on GitHub and losing them a week
                later.
              </span>{' '}
              So I built a place to keep them. Save links in collections and
              copy install commands for your project.
            </p>
          </div>
          {shared && (
            <p
              role="status"
              className={cn(
                'wrap-anywhere mt-8 max-w-xl rounded-xl border px-4 py-3 text-[15px]',
                'error' in shared
                  ? 'border-destructive/30 bg-destructive/10'
                  : 'border-ring/30 bg-accent text-accent-foreground',
              )}
            >
              {'error' in shared
                ? shared.error
                : `Someone shared “${shared.name}” with you. ${
                    shared.count
                      ? `Sign in to preview its ${shared.count} ${shared.count === 1 ? 'skill' : 'skills'} and choose whether to add the collection.`
                      : 'It has no skills yet. Sign in to add the collection.'
                  }`}
            </p>
          )}
          {notice && (
            <p
              role="status"
              className="mt-8 max-w-xl rounded-xl border border-border bg-background px-4 py-3 text-[15px]"
            >
              {notice}
            </p>
          )}
          <div
            id="hero-actions"
            className="mt-7 flex flex-wrap items-center gap-3 sm:mt-9"
          >
            <SignIn placement="hero" />
            <AuditLink />
          </div>
          <p className="mt-4 text-[13px] text-muted-foreground">
            Skill Layer saves references. Run the commands in your project to
            install skills. GitHub sign-in doesn’t request repository access.
          </p>
          <div className="mt-10 sm:mt-20">
            <LibraryStage />
          </div>
        </section>

        <Section id="library">
          <div className="mt-8 grid gap-x-16 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
            <h2 className="max-w-[20ch] text-balance font-[520] text-[2rem] leading-[1.1] tracking-[-0.02em] sm:text-[2.5rem]">
              Keep related skills in a collection
            </h2>
            <p className="max-w-[46ch] text-[17px] text-muted-foreground leading-[1.6] lg:pt-2">
              Group skills by project or by the work you do, like frontend
              development or code reviews. A skill can be in more than one
              collection.
            </p>
          </div>
          <div className="mt-12 grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-[1.25rem] bg-background ring-1 ring-border lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <HowCell
              title="Save skills from a link or command"
              visual={
                <ul className="space-y-2 font-mono text-[12px]">
                  {pasteFormats.map((format) => (
                    <li
                      key={format}
                      className="max-w-full truncate rounded-lg border border-border bg-code px-3 py-2.5 text-foreground/85"
                    >
                      {format}
                    </li>
                  ))}
                </ul>
              }
            >
              Paste a public GitHub link, a skills.sh link, or an{' '}
              <code>npx skills add</code> command. Choose which skills to save.
            </HowCell>
            <HowCell
              title="Share a collection"
              visual={
                <div className="rounded-lg border border-border bg-code px-3 py-2.5 font-mono text-[12px]">
                  <p className="truncate">
                    <span className="text-muted-foreground">
                      {new URL(origin).host}/
                    </span>
                    <span className="text-accent-foreground">
                      #collection=XZBLDoIwDIav0nTGJ
                    </span>
                  </p>
                  <p className="mt-2 font-sans text-[11px] text-muted-foreground">
                    Everything after the # stays in the browser.
                  </p>
                </div>
              }
            >
              Anyone with the link can sign in, preview the skills, and add a
              copy to their library.
            </HowCell>
          </div>
        </Section>

        <Section id="audit">
          <div className="mt-8 grid items-start gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,34rem)]">
            <div className="max-w-xl">
              <h2 className="max-w-[18ch] text-balance font-[520] text-[2rem] leading-[1.1] tracking-[-0.02em] sm:text-[2.5rem]">
                Check for conflicting skills
              </h2>
              <p className="mt-4 max-w-[50ch] text-[17px] text-muted-foreground leading-[1.6]">
                The audit looks for different definitions of the same skill. It
                uses tool documentation and your settings to show which copies
                Claude Code, Codex, Grok Build and the Grok Build CLI are
                expected to find.
              </p>
              <p className="mt-4 max-w-[50ch] text-[17px] text-muted-foreground leading-[1.6]">
                The scan is read-only, stays on your computer, and needs no
                account.
              </p>
              <div className="mt-8">
                <CopyCommand command="npx skill-layer" />
              </div>
              <p className="mt-3 max-w-[50ch] text-[13px] text-muted-foreground">
                Run this in your project folder to open the audit in your
                browser. Add <code className="font-mono">audit</code> to print
                the report in your terminal. Use Node.js 24 or 26. If you’re on
                Node.js 22, use 22.22 or later.
              </p>
              <a
                href={`${repository}#audit-the-skills-on-your-machine`}
                className="touch-target focus-ring mt-6 inline-flex items-center gap-1 rounded-sm font-medium text-[14px] transition-colors duration-150 hover:text-accent-foreground"
              >
                What the audit checks
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </a>
            </div>
            <AuditPreview />
          </div>
        </Section>

        <Section className="pb-24 sm:pb-32">
          <div className="mt-8 grid items-end gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_auto]">
            <div>
              <h2 className="max-w-[18ch] text-balance font-[520] text-[2rem] leading-[1.1] tracking-[-0.02em] sm:text-[2.75rem]">
                Save your first skill
              </h2>
              <p className="mt-4 max-w-[44ch] text-[17px] text-muted-foreground leading-[1.6]">
                Sign in with GitHub and paste a skill link. Your library is
                private to your account.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <SignIn placement="hero" />
              <AuditLink />
            </div>
          </div>
        </Section>
      </main>

      <footer className="border-border border-t">
        <div className="site-container mx-auto flex flex-col gap-6 py-10 text-[13px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <Wordmark className="text-[15px] text-foreground" />
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
            <a
              href={repository}
              className="touch-target focus-ring inline-flex items-center gap-1 rounded-sm transition-colors duration-150 hover:text-foreground"
            >
              Source on GitHub
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </a>
            <a
              href={skillsCli}
              className="touch-target focus-ring inline-flex items-center gap-1 rounded-sm transition-colors duration-150 hover:text-foreground"
            >
              skills CLI
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </a>
            <a
              href={`${repository}/blob/main/LICENSE`}
              className="touch-target focus-ring inline-flex items-center gap-1 rounded-sm transition-colors duration-150 hover:text-foreground"
            >
              MIT license
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </a>
          </nav>
        </div>
      </footer>
    </div>
  )
}
