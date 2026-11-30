import { Check, ClipboardCopy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '~/components/ui/button'
import { linkedCollectionData } from '../../../shared/collection-link'

export const pendingCollectionKey = 'skill-layer:pending-collection'

const collection = [
  {
    name: 'frontend-design',
    source: 'anthropics/skills/skills/frontend-design',
  },
  { name: 'canvas-design', source: 'anthropics/skills/skills/canvas-design' },
  { name: 'impeccable', source: 'pbakaus/impeccable' },
]

function GitHubMark() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  )
}

function SignIn({ size = 'default' }: { size?: 'default' | 'small' }) {
  return (
    <form method="post" action="/auth/login">
      <Button
        type="submit"
        variant={size === 'small' ? 'secondary' : 'primary'}
        size={size}
      >
        <GitHubMark />
        {size === 'small' ? 'Sign in' : 'Continue with GitHub'}
      </Button>
    </form>
  )
}

export function CopyCommand({ command }: { command: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  return (
    <div className="inline-flex max-w-full items-center gap-1 rounded-lg border border-border bg-background py-1 pr-1 pl-3 font-mono text-sm">
      <span className="wrap-anywhere min-w-0">
        <span aria-hidden="true" className="text-muted-foreground">
          ${' '}
        </span>
        {command}
      </span>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Copy ${command}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(command)
            setState('copied')
            setTimeout(() => setState('idle'), 1800)
          } catch {
            setState('failed')
          }
        }}
      >
        {state === 'copied' ? (
          <Check aria-hidden="true" className="text-primary" />
        ) : (
          <ClipboardCopy aria-hidden="true" />
        )}
      </Button>
      <span aria-live="polite" className="sr-only">
        {state === 'copied'
          ? 'Copied'
          : state === 'failed'
            ? 'Clipboard unavailable. Select the command to copy it.'
            : ''}
      </span>
    </div>
  )
}

function CollectionPreview() {
  return (
    <figure className="welcome-rise w-full overflow-hidden rounded-xl bg-background shadow-[0_24px_48px_-24px_color-mix(in_srgb,var(--color-primary)_35%,transparent)] ring-1 ring-foreground/10">
      <figcaption className="sr-only">
        Example: a collection of three saved skills and the install command
        Skill Layer prepares for them.
      </figcaption>
      <div className="flex items-baseline justify-between border-border border-b px-5 py-4">
        <p className="font-semibold">Frontend work</p>
        <p className="text-muted-foreground text-xs tabular-nums">3 skills</p>
      </div>
      <ul className="divide-y divide-border">
        {collection.map((skill, index) => (
          <li
            key={skill.name}
            className="welcome-row flex items-start gap-3 bg-accent px-5 py-3"
            style={{ '--row': index } as React.CSSProperties}
          >
            <span className="welcome-check mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground">
              <Check className="size-3" strokeWidth={3} aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block font-medium text-sm">{skill.name}</span>
              <span className="block truncate font-mono text-muted-foreground text-xs">
                {skill.source}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <pre className="welcome-command wrap-anywhere whitespace-pre-wrap border-border border-t bg-code px-5 py-4 font-mono text-[12.5px] leading-5">
        {`npx skills add anthropics/skills/skills/frontend-design \\
  --skill frontend-design
npx skills add anthropics/skills/skills/canvas-design \\
  --skill canvas-design
npx skills add pbakaus/impeccable \\
  --skill impeccable`}
      </pre>
    </figure>
  )
}

export function AuditPreview() {
  return (
    <figure className="overflow-hidden rounded-xl bg-foreground text-background shadow-[0_24px_48px_-28px_color-mix(in_srgb,var(--color-foreground)_60%,transparent)]">
      <figcaption className="sr-only">
        Example terminal output of skill-layer audit, listing one skill with
        different definitions in two folders.
      </figcaption>
      <pre className="wrap-anywhere whitespace-pre-wrap p-5 font-mono text-[12.5px] leading-5">
        <span className="opacity-60">$ </span>
        {'npx skill-layer audit\n'}
        <span className="font-semibold">Skill Layer audit</span>
        {' · '}
        <span className="text-caution">1 skill name to review</span>
        {'\n'}
        <span className="opacity-60">
          {'48 skill locations · user folders and ~/code/shop\n\n'}
        </span>
        <span className="font-semibold">{'Different definitions (1)\n'}</span>
        {'  deploy\n    ~/.agents/skills/deploy/SKILL.md\n'}
        <span className="opacity-60">{'      read by Codex, Cursor\n'}</span>
        {'    ~/code/shop/.claude/skills/deploy/SKILL.md\n'}
        <span className="opacity-60">
          {'      read by Claude Code, Cursor\n'}
        </span>
        {'    Cursor: 2 copies may be found.'}
      </pre>
    </figure>
  )
}

export function Welcome({ notice }: { notice: string | null }) {
  const [sharedLink, setSharedLink] = useState(false)
  useEffect(() => {
    const data = linkedCollectionData(window.location.hash)
    if (!data) return
    sessionStorage.setItem(pendingCollectionKey, data)
    setSharedLink(true)
  }, [])
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="library-container mx-auto flex h-16 items-center justify-between">
        <p className="font-semibold text-xl tracking-[-0.04em]">
          skill layer<span className="text-primary">.</span>
        </p>
        <SignIn size="small" />
      </header>
      <main>
        <section className="library-container mx-auto grid items-center gap-12 pt-10 pb-20 sm:pt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)] lg:gap-16 lg:pt-24 lg:pb-28">
          <div className="max-w-xl">
            <h1 className="font-semibold text-[2.5rem] leading-[1.05] tracking-[-0.035em] sm:text-5xl">
              Keep the agent skills worth reaching for
              <span className="text-primary">.</span>
            </h1>
            <p className="mt-5 max-w-[56ch] text-base text-muted-foreground leading-7">
              Save skills from GitHub and skills.sh into your own library, group
              them into collections, and copy the install commands when a
              project needs them. Your tools do the installing.
            </p>
            {sharedLink && (
              <p
                role="status"
                className="mt-6 rounded-lg border border-primary/20 bg-accent px-4 py-3 text-accent-foreground text-sm"
              >
                Someone shared a collection with you. Sign in to preview it;
                nothing is added until you confirm.
              </p>
            )}
            {notice && (
              <p
                role="status"
                className="mt-6 rounded-lg border border-border bg-background px-4 py-3 text-sm"
              >
                {notice}
              </p>
            )}
            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
              <SignIn />
              <p className="text-muted-foreground text-sm">
                Saving a skill never installs it.
              </p>
            </div>
          </div>
          <CollectionPreview />
        </section>
        <section className="border-border border-t bg-background">
          <div className="library-container mx-auto grid items-center gap-10 py-16 sm:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:gap-16">
            <div className="max-w-xl">
              <h2 className="font-semibold text-2xl tracking-[-0.025em] sm:text-3xl">
                See which copies your agents find
              </h2>
              <p className="mt-4 max-w-[56ch] text-base text-muted-foreground leading-7">
                The local audit reads the skill folders of Claude Code, Codex
                and Cursor on your computer. It flags conflicting copies,
                compares whole folders, and writes a fix prompt for the agent
                you choose. It only reads; nothing leaves your machine.
              </p>
              <div className="mt-6">
                <CopyCommand command="npx skill-layer" />
              </div>
            </div>
            <AuditPreview />
          </div>
        </section>
      </main>
      <footer className="library-container mx-auto flex flex-wrap items-center justify-between gap-3 py-8 text-muted-foreground text-sm">
        <p>
          skill layer<span className="text-primary">.</span>
        </p>
        <p>References only. Installing stays with the skills CLI.</p>
      </footer>
    </div>
  )
}
