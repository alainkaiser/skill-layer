import { Check, Copy, Terminal, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'
import { Dialog, DialogContent } from '~/components/ui/dialog'
import { Path } from '~/components/ui/path'
import type { Skill } from '~/data/library'
import {
  skillCommands,
  skillNameCollisions,
  skillsWithoutCommands,
} from '~/lib/commands'

export function CommandsDialog({
  skills,
  scope,
  finalFocus,
  onRemove,
  onClose,
}: {
  skills: Skill[]
  scope:
    | { kind: 'selection'; outside: number }
    | { kind: 'collection'; name: string }
  finalFocus: () => HTMLElement | null
  onRemove: (id: string) => void
  onClose: () => void
}) {
  const [copied, setCopied] = useState('')
  const [error, setError] = useState('')
  const collisions = skillNameCollisions(skills)
  const conflictingNames = new Map<string, string>()
  for (const [name, items] of collisions)
    for (const skill of items) conflictingNames.set(skill.id, name)
  const unsafe = new Set(skillsWithoutCommands(skills).map((skill) => skill.id))
  const commands = skillCommands(skills)
  const text = commands.join('\n\n')
  const listRef = useRef<HTMLUListElement>(null)
  const reasonId = useId()
  const selectionTitleRef = useRef<HTMLHeadingElement>(null)
  const codeRef = useRef<HTMLTextAreaElement>(null)
  const copyRef = useRef<HTMLButtonElement>(null)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(text)
      setError('')
      setTimeout(() => setCopied(''), 1800)
    } catch {
      setError(
        'Clipboard access is unavailable. The commands are selected above; copy them with your keyboard.',
      )
      codeRef.current?.focus()
      codeRef.current?.select()
    }
  }
  return (
    <Dialog
      defaultOpen
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent
        title={
          scope.kind === 'collection'
            ? `Commands for ${scope.name}`
            : 'Get commands'
        }
        description={
          scope.kind === 'collection'
            ? 'Your library selection stays unchanged. Run in your project’s terminal; the skills CLI handles installation and tool selection.'
            : `${scope.outside ? `Includes ${scope.outside} selected ${scope.outside === 1 ? 'skill' : 'skills'} outside this view. ` : ''}Run in your project’s terminal; the skills CLI handles installation and tool selection.`
        }
        initialFocus={(type) =>
          type === 'touch' || !copyRef.current || copyRef.current.disabled
            ? true
            : copyRef.current
        }
        finalFocus={finalFocus}
        className="max-w-2xl"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {error && (
              <p role="alert" className="field-copy w-full text-destructive">
                {error}
              </p>
            )}
            <Button
              ref={copyRef}
              variant="primary"
              disabled={!text}
              onClick={copy}
            >
              {copied === text && text ? (
                <Check aria-hidden="true" />
              ) : (
                <Copy aria-hidden="true" />
              )}
              <span aria-live="polite">
                {copied === text && text ? 'Copied' : 'Copy commands'}
              </span>
            </Button>
          </div>
        }
      >
        <div className="space-y-5">
          {skills.length > 0 && (
            <section
              aria-label="Install commands"
              data-copied={copied === text && text ? '' : undefined}
              className="overflow-hidden rounded-lg border border-border bg-code transition-[background-color,border-color] duration-500 data-copied:border-primary/30 data-copied:bg-accent motion-reduce:transition-none"
            >
              <div className="flex items-center gap-2 border-border border-b px-3 py-2 text-muted-foreground text-xs">
                <Terminal className="size-3.5" aria-hidden="true" />
                {commands.length
                  ? `${commands.length} ${commands.length === 1 ? 'command' : 'commands'} · project installation`
                  : 'Project installation'}
              </div>
              {text ? (
                <textarea
                  ref={codeRef}
                  aria-label="Install commands"
                  name="commands"
                  readOnly
                  spellCheck={false}
                  rows={text.split('\n').length + 1}
                  value={text}
                  className="block min-h-20 w-full resize-none whitespace-pre-wrap break-words border-0 bg-transparent p-4 font-mono text-base leading-6 outline-hidden [field-sizing:content] focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid focus-visible:-outline-offset-2 sm:text-[0.8125rem] sm:leading-5"
                />
              ) : (
                <p className="field-copy p-4 text-muted-foreground">
                  {collisions.length && unsafe.size
                    ? 'Resolve the conflicting skills and remove the unsafe ones below.'
                    : collisions.length
                      ? 'Resolve the conflicting skills below.'
                      : 'Remove the skills marked below.'}
                </p>
              )}
            </section>
          )}
          <section
            aria-label={
              scope.kind === 'collection'
                ? 'Collection skills'
                : 'Selected skills'
            }
          >
            <h3
              ref={selectionTitleRef}
              tabIndex={-1}
              className="field-copy mb-2 font-medium outline-none"
            >
              {scope.kind === 'selection' && scope.outside > 0 ? 'All ' : ''}
              {skills.length} {scope.kind === 'selection' ? 'selected ' : ''}
              {skills.length === 1 ? 'skill' : 'skills'}
              {scope.kind === 'collection' ? ' from this collection' : ''}
            </h3>
            {collisions.length > 0 && (
              <p
                role="alert"
                className="field-copy mb-2 rounded-md border border-destructive/25 bg-destructive/5 p-3 text-destructive"
              >
                These skills share an install name. Keep one from each conflict
                before copying commands.
              </p>
            )}
            {unsafe.size > 0 && (
              <p
                role="alert"
                className="field-copy mb-2 rounded-md border border-destructive/25 bg-destructive/5 p-3 text-destructive"
              >
                Some install names or sources contain characters that can't be
                quoted safely for every shell. Remove those skills to copy
                commands for the rest.
              </p>
            )}
            <ul ref={listRef} className="divide-y divide-border">
              {skills.map((skill, index) => (
                <li
                  key={skill.id}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <p className="field-copy break-words font-medium">
                      {skill.title}
                    </p>
                    <p className="wrap-anywhere font-mono text-muted-foreground text-xs">
                      <Path value={skill.source} />
                    </p>
                    {conflictingNames.has(skill.id) && (
                      <p
                        id={`${reasonId}-conflict-${index}`}
                        className="field-copy w-full text-destructive"
                      >
                        Conflicting install name:{' '}
                        <code className="wrap-anywhere font-mono">
                          {conflictingNames.get(skill.id)}
                        </code>
                      </p>
                    )}
                    {unsafe.has(skill.id) && (
                      <p
                        id={`${reasonId}-unsafe-${index}`}
                        className="field-copy w-full text-destructive"
                      >
                        Install name{' '}
                        <code className="wrap-anywhere font-mono">
                          {skill.name}
                        </code>{' '}
                        or its source can't be quoted safely for every shell.
                      </p>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${skill.title} (${skill.source}) from ${scope.kind === 'selection' ? 'selection' : 'these commands'}`}
                    aria-describedby={
                      [
                        conflictingNames.has(skill.id) &&
                          `${reasonId}-conflict-${index}`,
                        unsafe.has(skill.id) && `${reasonId}-unsafe-${index}`,
                      ]
                        .filter(Boolean)
                        .join(' ') || undefined
                    }
                    onClick={() => {
                      const buttons =
                        listRef.current?.querySelectorAll('button')
                      const next = buttons?.[index + 1] ?? buttons?.[index - 1]
                      if (next) next.focus()
                      else selectionTitleRef.current?.focus()
                      onRemove(skill.id)
                    }}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
            {!skills.length && (
              <p className="field-copy text-muted-foreground">
                {scope.kind === 'collection'
                  ? 'No skills left in these commands. Close and reopen collection commands to start again.'
                  : 'Your selection is empty. Add skills from the library.'}
              </p>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
