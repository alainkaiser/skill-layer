import { ArrowRight } from 'lucide-react'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'
import { Dialog, DialogClose, DialogContent } from '~/components/ui/dialog'
import { Field, FieldLabel, Form, Input } from '~/components/ui/field'
import { Path } from '~/components/ui/path'
import type { Collection, LibraryDocument } from '~/data/library'
import { skillNameCollisions } from '~/lib/commands'
import {
  linkedCollectionData,
  readCollectionLink,
} from '../../../shared/collection-link'
import {
  availableCollectionName,
  parseSharedCollection,
  prepareCollectionImport,
  readSharedCollection,
  referenceKey,
  type SharedCollection,
} from '../../../shared/collection-sharing'
import { SkillDescription } from './skill-description'

export function ImportCollectionDialog({
  library,
  initial,
  finalFocus,
  onImport,
  onOpen,
  onClose,
}: {
  library: LibraryDocument
  initial?: SharedCollection
  finalFocus: () => HTMLElement | null
  onImport: (collection: SharedCollection) => Promise<Collection>
  onOpen: (collection: Collection) => void
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<SharedCollection | null>(
    initial ?? null,
  )
  const [name, setName] = useState(() =>
    initial ? availableCollectionName(library, initial) : '',
  )
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (preview) nameRef.current?.focus()
  }, [preview])
  const formId = useId()
  const errorId = useId()
  const labelId = useId()
  const plan = useMemo(() => {
    if (!preview) return null
    try {
      if ([...name.trim()].length > 60)
        throw new Error('Collection names can be up to 60 characters.')
      const shared = parseSharedCollection({ ...preview, name })
      const prepared = prepareCollectionImport(library, shared)
      return {
        kind: 'ready' as const,
        shared,
        existing:
          prepared.library === library ? prepared.collection : undefined,
      }
    } catch (error) {
      return {
        kind: 'error' as const,
        message:
          error instanceof Error
            ? error.message
            : 'This collection could not be imported.',
      }
    }
  }, [preview, name, library])
  const saved = new Map(
    library.skills.map((skill) => [referenceKey(skill), skill]),
  )
  const reused =
    preview?.skills.filter((skill) => saved.has(referenceKey(skill))).length ??
    0
  const collisions = preview
    ? skillNameCollisions(
        preview.skills.map((skill) => ({
          ...skill,
          id: referenceKey(skill),
          collections: [],
        })),
      )
    : []
  async function submit() {
    if (pending) return
    setError('')
    if (!preview) {
      try {
        const link = URL.canParse(text.trim())
          ? linkedCollectionData(new URL(text.trim()).hash)
          : null
        const shared = link
          ? await readCollectionLink(link)
          : readSharedCollection(text)
        setPreview(shared)
        setName(availableCollectionName(library, shared))
      } catch (error) {
        setError(
          error instanceof Error
            ? error.message
            : 'This collection could not be read.',
        )
        textRef.current?.focus()
      }
      return
    }
    if (plan?.kind !== 'ready') {
      nameRef.current?.focus()
      return
    }
    if (plan.existing) {
      onOpen(plan.existing)
      return
    }
    setPending(true)
    try {
      onOpen(await onImport(plan.shared))
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Your collection could not be saved. Try again.',
      )
    } finally {
      setPending(false)
    }
  }
  const message = error || (plan?.kind === 'error' ? plan.message : '')
  return (
    <Dialog
      defaultOpen
      onOpenChange={(open, event) => {
        if (pending) event.cancel()
        else if (!open) onClose()
      }}
    >
      <DialogContent
        title={preview ? 'Preview collection' : 'Import collection'}
        description={
          preview
            ? 'Add an independent copy to your library. Nothing is installed.'
            : 'Paste a collection link or text copied from Skill Layer.'
        }
        initialFocus={(type) =>
          type === 'touch' ? true : (nameRef.current ?? textRef.current)
        }
        finalFocus={finalFocus}
        busy={pending}
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {preview && !initial ? (
              <Button
                variant="ghost"
                disabled={pending}
                onClick={() => {
                  setPreview(null)
                  setError('')
                  requestAnimationFrame(() => textRef.current?.focus())
                }}
              >
                Back
              </Button>
            ) : (
              <DialogClose render={<Button variant="ghost" />}>
                Cancel
              </DialogClose>
            )}
            <Button
              type="submit"
              form={formId}
              variant="primary"
              disabled={pending || plan?.kind === 'error'}
              focusableWhenDisabled={pending}
              aria-labelledby={labelId}
            >
              <span id={labelId}>
                {pending
                  ? 'Importing…'
                  : !preview
                    ? 'Preview collection'
                    : plan?.kind === 'ready' && plan.existing
                      ? 'Open collection'
                      : 'Import collection'}
              </span>
              {!preview && <ArrowRight aria-hidden="true" />}
            </Button>
          </div>
        }
      >
        <Form id={formId} onFormSubmit={submit}>
          {!preview ? (
            <div className="space-y-2">
              <label
                htmlFor={`${formId}-data`}
                className="field-copy font-medium"
              >
                Collection link or text
              </label>
              <textarea
                ref={textRef}
                id={`${formId}-data`}
                name="collection-data"
                value={text}
                onKeyDown={(event) => {
                  if (
                    event.key === 'Enter' &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault()
                    event.currentTarget.form?.requestSubmit()
                  }
                }}
                onChange={(event) => {
                  setText(event.target.value)
                  setError('')
                }}
                rows={8}
                spellCheck={false}
                aria-invalid={!!error}
                aria-describedby={message ? errorId : undefined}
                placeholder="Paste the link or text from Share collection…"
                className="focus-ring max-h-60 min-h-32 w-full resize-none rounded-md border border-control-border bg-background p-4 font-mono text-base [field-sizing:content] placeholder:font-sans aria-invalid:border-destructive sm:text-sm"
              />
              <p className="field-copy text-pretty text-muted-foreground">
                You’ll review the name and skills before saving.{' '}
                <span className="max-sm:hidden">
                  <kbd className="font-sans">Enter</kbd> to continue.
                </span>
              </p>
              {message && (
                <p
                  id={errorId}
                  role="alert"
                  className="field-copy text-destructive"
                >
                  {message}
                </p>
              )}
            </div>
          ) : (
            <>
              <Field name="name" invalid={plan?.kind === 'error'}>
                <FieldLabel>Collection name</FieldLabel>
                <Input
                  ref={nameRef}
                  value={name}
                  maxLength={60}
                  disabled={pending}
                  onValueChange={(value) => {
                    setName(value)
                    setError('')
                  }}
                  aria-describedby={message ? errorId : undefined}
                />
                {message && (
                  <p
                    id={errorId}
                    role="alert"
                    className="field-copy text-destructive"
                  >
                    {message}
                  </p>
                )}
              </Field>
              {name !== preview.name && (
                <p className="field-copy text-muted-foreground">
                  Shared as “{preview.name}”. Your existing collections stay
                  unchanged.
                </p>
              )}
              {plan?.kind === 'ready' && plan.existing && (
                <p
                  role="status"
                  className="field-copy rounded-md bg-accent p-3 text-accent-foreground"
                >
                  You already have this collection. Open it without adding
                  another copy.
                </p>
              )}
              <section aria-label="Collection preview">
                <h3 className="field-copy mb-2 font-medium tabular-nums">
                  {preview.skills.length}{' '}
                  {preview.skills.length === 1 ? 'skill' : 'skills'} ·{' '}
                  {preview.skills.length - reused} new · {reused} already saved
                </h3>
                <ul className="divide-y divide-border">
                  {preview.skills.map((reference) => {
                    const existing = saved.get(referenceKey(reference))
                    const skill = existing ?? reference
                    return (
                      <li
                        key={referenceKey(reference)}
                        className="space-y-1 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                          <p className="field-copy break-words font-medium">
                            {skill.title}
                          </p>
                          <p className="text-muted-foreground text-sm sm:text-xs">
                            {existing ? 'Already saved' : 'New reference'}
                          </p>
                        </div>
                        <p className="wrap-anywhere font-mono text-muted-foreground text-sm sm:text-xs">
                          <Path value={skill.source} /> · {skill.name}
                        </p>
                        {skill.description && (
                          <SkillDescription
                            name={skill.title}
                            description={skill.description}
                          />
                        )}
                      </li>
                    )
                  })}
                </ul>
                {!preview.skills.length && (
                  <p className="field-copy text-muted-foreground">
                    This is an empty collection. You can add skills later.
                  </p>
                )}
              </section>
              {!!collisions.length && (
                <p className="field-copy rounded-md bg-muted p-3">
                  Some skills share an install name. You can keep them in your
                  library; you’ll choose between them when getting commands.
                </p>
              )}
              <p className="field-copy text-muted-foreground">
                New details are shown as shared, without checking GitHub.
                Already saved skills keep your details and other collections.
                Future changes won’t sync.
              </p>
            </>
          )}
        </Form>
      </DialogContent>
    </Dialog>
  )
}
