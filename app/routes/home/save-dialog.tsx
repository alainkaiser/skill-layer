import { ArrowRight, Link, LoaderCircle } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'
import { Checkbox } from '~/components/ui/checkbox'
import { Dialog, DialogClose, DialogContent } from '~/components/ui/dialog'
import { Form } from '~/components/ui/field'
import { Path } from '~/components/ui/path'
import type { Collection, Skill, SkillReference } from '~/data/library'
import { resolveSource } from '~/lib/api'
import {
  MAX_REFERENCE_LENGTH,
  REFERENCE_TOO_LONG_MESSAGE,
} from '../../../shared/library-schema'
import { CollectionChoices } from './collection-dialog'
import { SkillDescription } from './skill-description'

export function SaveDialog({
  accountId,
  skills,
  collections,
  initialCollection,
  initialReference = '',
  onSave,
  onClose,
}: {
  accountId: string
  skills: Skill[]
  collections: Collection[]
  initialCollection?: string
  initialReference?: string
  onSave: (skills: Skill[]) => Promise<boolean>
  onClose: () => void
}) {
  const formId = useId()
  const [reference, setReference] = useState(initialReference)
  const [candidates, setCandidates] = useState<SkillReference[] | null>(null)
  const [chosen, setChosen] = useState<number[]>([])
  const [memberships, setMemberships] = useState<string[]>(
    initialCollection ? [initialCollection] : [],
  )
  const [busy, setBusy] = useState<'lookup' | 'save' | null>(null)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const submitRef = useRef<HTMLButtonElement>(null)
  const previewRef = useRef<HTMLLegendElement>(null)
  const focusPreview = useRef(false)
  const requestRef = useRef<AbortController | null>(null)
  useEffect(() => () => requestRef.current?.abort(), [])
  useLayoutEffect(() => {
    if (candidates && focusPreview.current) {
      previewRef.current?.focus()
      focusPreview.current = false
    }
  }, [candidates])
  const savable = (candidates ?? []).flatMap((candidate, index) =>
    alreadySaved(candidate) ? [] : [index],
  )
  const allChosen =
    savable.length > 0 && savable.every((index) => chosen.includes(index))
  const allSaved = candidates !== null && savable.length === 0
  function alreadySaved(candidate: SkillReference) {
    return skills.some(
      (skill) =>
        skill.source === candidate.source && skill.name === candidate.name,
    )
  }
  const close = () => {
    requestRef.current?.abort()
    onClose()
  }

  async function submit() {
    if (busy) return
    if (!candidates) {
      if (reference.length > MAX_REFERENCE_LENGTH) {
        setError(REFERENCE_TOO_LONG_MESSAGE)
        return
      }
      const request = new AbortController()
      requestRef.current = request
      setBusy('lookup')
      setError('')
      try {
        const resolved = await resolveSource(
          reference,
          request.signal,
          accountId,
        )
        if (request.signal.aborted) return
        focusPreview.current = document.activeElement === submitRef.current
        setCandidates(resolved.skills)
        setChosen(
          resolved.skills.length === 1 && !alreadySaved(resolved.skills[0])
            ? [0]
            : [],
        )
      } catch (failure) {
        if (!request.signal.aborted)
          setError(
            failure instanceof Error
              ? failure.message
              : 'Could not look up this source.',
          )
      } finally {
        if (!request.signal.aborted) setBusy(null)
      }
      return
    }
    const additions = candidates
      .filter((skill, index) => chosen.includes(index) && !alreadySaved(skill))
      .map((skill) => ({
        ...skill,
        id: crypto.randomUUID(),
        collections: memberships,
      }))
    if (!additions.length) return
    setBusy('save')
    try {
      await onSave(additions)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog
      defaultOpen
      onOpenChange={(open, event) => {
        if (busy === 'save') event.cancel()
        else if (!open) close()
      }}
    >
      <DialogContent
        title="Save a skill"
        description="A useful reference, ready for your next project."
        busy={busy === 'save'}
        initialFocus={(type) => (type === 'touch' ? true : inputRef.current)}
        className="max-w-xl"
        footer={
          <div className="flex items-center justify-end gap-2">
            {!allSaved && (
              <DialogClose
                disabled={busy === 'save'}
                render={<Button variant="ghost" />}
              >
                Cancel
              </DialogClose>
            )}
            {allSaved ? (
              <DialogClose render={<Button variant="primary" />}>
                Done
              </DialogClose>
            ) : (
              <Button
                ref={submitRef}
                type="submit"
                form={formId}
                variant="primary"
                focusableWhenDisabled={busy !== null}
                disabled={
                  !!busy || (candidates !== null && chosen.length === 0)
                }
              >
                {busy === 'save'
                  ? 'Saving…'
                  : busy === 'lookup'
                    ? 'Previewing…'
                    : candidates
                      ? chosen.length === 0
                        ? 'Save skills'
                        : `Save ${chosen.length === 1 ? 'skill' : `${chosen.length} skills`}`
                      : 'Preview skills'}
                {!candidates && <ArrowRight aria-hidden="true" />}
              </Button>
            )}
          </div>
        }
      >
        <Form id={formId} onFormSubmit={submit}>
          <div className="space-y-2">
            <label
              htmlFor="skill-reference"
              className="field-copy block font-medium"
            >
              Skill link or install command
            </label>
            <div className="relative">
              <Link
                className="absolute top-3 left-3 size-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              <textarea
                id="skill-reference"
                name="reference"
                ref={inputRef}
                rows={2}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                value={reference}
                disabled={busy === 'save'}
                required
                aria-invalid={!!error}
                aria-describedby={
                  error ? 'reference-help reference-error' : 'reference-help'
                }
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
                  requestRef.current?.abort()
                  setReference(event.target.value)
                  setCandidates(null)
                  setChosen([])
                  setError('')
                  setBusy(null)
                }}
                placeholder="Paste a skills.sh link, GitHub link, or npx skills add command…"
                className="focus-ring max-h-40 min-h-20 w-full resize-none rounded-md border border-control-border bg-background py-2 pr-3 pl-9 text-base [field-sizing:content] placeholder:text-muted-foreground aria-invalid:border-destructive sm:text-sm"
              />
            </div>
            <p id="reference-help" className="text-muted-foreground text-xs">
              Public GitHub sources. Only references are saved; nothing is
              installed.
              {(!candidates || chosen.length > 0) && (
                <span className="max-sm:hidden">
                  {' '}
                  <kbd className="font-sans">Enter</kbd> to{' '}
                  {candidates ? 'save' : 'continue'}.
                </span>
              )}
            </p>
            {error && (
              <p
                id="reference-error"
                role="alert"
                className="field-copy text-destructive"
              >
                {error}
              </p>
            )}
          </div>
          {busy === 'lookup' && (
            <div role="status" aria-label="Reading skills from this source">
              <p className="field-copy mb-2 flex items-center gap-2 text-muted-foreground">
                <LoaderCircle
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                Reading skills from this source…
              </p>
              <div
                aria-hidden="true"
                className="divide-y divide-border rounded-lg border border-border px-3"
              >
                {[0, 1, 2].map((row) => (
                  <div key={row} className="flex gap-3 py-3">
                    <span className="size-4 shrink-0 rounded-sm bg-muted" />
                    <span className="flex-1 space-y-2">
                      <span className="block h-3 w-1/3 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                      <span className="block h-3 w-4/5 animate-pulse rounded bg-muted/70 motion-reduce:animate-none" />
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {candidates && allSaved && (
            <p
              ref={previewRef}
              tabIndex={-1}
              role="status"
              className="field-copy focus-ring rounded-lg bg-accent p-4 text-accent-foreground"
            >
              {candidates.length === 1
                ? `${candidates[0].title} is already in your library.`
                : `All ${candidates.length} skills from this source are already in your library.`}
            </p>
          )}
          {candidates && !allSaved && (
            <>
              {collections.length > 0 && (
                <CollectionChoices
                  collections={collections}
                  chosen={memberships}
                  onChange={setMemberships}
                  disabled={busy === 'save'}
                />
              )}
              <fieldset disabled={busy === 'save'}>
                <legend
                  ref={previewRef}
                  tabIndex={-1}
                  className="field-copy focus-ring mb-2 rounded-sm font-medium"
                >
                  Choose skills to save{' '}
                  <span className="ml-1 font-normal text-muted-foreground tabular-nums">
                    {savable.length}
                    {candidates.length > savable.length &&
                      ` new · ${candidates.length - savable.length} already saved`}
                  </span>
                </legend>
                <div className="divide-y divide-border rounded-lg border border-border px-3">
                  {savable.length > 1 && (
                    <div className="flex items-center gap-3 py-2.5">
                      <Checkbox
                        id="preview-all"
                        checked={allChosen}
                        indeterminate={chosen.length > 0 && !allChosen}
                        onCheckedChange={(checked) =>
                          setChosen(checked ? savable : [])
                        }
                      />
                      <label
                        htmlFor="preview-all"
                        className="field-copy cursor-pointer text-muted-foreground"
                      >
                        Select all
                      </label>
                    </div>
                  )}
                  {savable.map((index) => {
                    const skill = candidates[index]
                    return (
                      <div
                        key={`${skill.source}/${skill.name}`}
                        className="flex items-start gap-3 py-3"
                      >
                        <Checkbox
                          id={`preview-${index}`}
                          aria-labelledby={`preview-name-${index}`}
                          className="mt-0.5"
                          checked={chosen.includes(index)}
                          disabled={busy === 'save'}
                          onCheckedChange={(checked) =>
                            setChosen((current) =>
                              checked
                                ? [...current, index]
                                : current.filter((value) => value !== index),
                            )
                          }
                        />
                        <div className="min-w-0 flex-1">
                          <label
                            htmlFor={`preview-${index}`}
                            id={`preview-name-${index}`}
                            className="field-copy cursor-pointer break-words font-medium"
                          >
                            {skill.title}
                          </label>
                          <p className="wrap-anywhere font-mono text-muted-foreground text-xs">
                            <Path value={skill.source} />
                          </p>
                          <SkillDescription
                            name={skill.title}
                            description={skill.description}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
                {candidates.length > savable.length && (
                  <p className="field-copy mt-2 text-muted-foreground">
                    Already in your library:{' '}
                    {candidates
                      .filter(alreadySaved)
                      .map((skill) => skill.title)
                      .join(', ')}
                  </p>
                )}
              </fieldset>
            </>
          )}
        </Form>
      </DialogContent>
    </Dialog>
  )
}
