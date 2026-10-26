import { Check, Copy } from 'lucide-react'
import { type RefObject, useId, useMemo, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'
import { Dialog, DialogContent } from '~/components/ui/dialog'
import type { Collection, Skill } from '~/data/library'
import { shareCollection } from '../../../shared/collection-sharing'

export function ShareCollectionDialog({
  collection,
  skills,
  finalFocus,
  onClose,
}: {
  collection: Collection
  skills: Skill[]
  finalFocus: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')
  const dataRef = useRef<HTMLTextAreaElement>(null)
  const detailsRef = useRef<HTMLDetailsElement>(null)
  const dataId = useId()
  const payload = useMemo(() => {
    try {
      return { text: shareCollection(collection, skills), error: '' }
    } catch (error) {
      return {
        text: '',
        error:
          error instanceof Error
            ? error.message
            : 'This collection could not be shared.',
      }
    }
  }, [collection, skills])
  const members = skills.filter((skill) =>
    skill.collections.includes(collection.id),
  )
  async function copy() {
    try {
      await navigator.clipboard.writeText(payload.text)
      setCopied(true)
      setCopyError('')
    } catch {
      setCopyError(
        'Clipboard access is unavailable. Copy the selected collection data below.',
      )
      if (detailsRef.current) detailsRef.current.open = true
      dataRef.current?.focus()
      dataRef.current?.select()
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
        title="Share collection"
        description="Send a copy to someone using Skill Layer. They can preview it before adding it to their library."
        finalFocus={finalFocus}
        footer={
          <div className="flex flex-wrap justify-end gap-3">
            {copyError && (
              <p role="alert" className="field-copy w-full text-destructive">
                {copyError}
              </p>
            )}
            <Button variant="primary" disabled={!payload.text} onClick={copy}>
              {copied ? (
                <Check aria-hidden="true" />
              ) : (
                <Copy aria-hidden="true" />
              )}
              <span aria-live="polite">
                {copied ? 'Copied' : 'Copy collection'}
              </span>
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <h3 className="break-words font-medium">{collection.name}</h3>
            <p className="field-copy text-muted-foreground tabular-nums">
              {members.length} {members.length === 1 ? 'skill' : 'skills'}
            </p>
          </div>
          <ul aria-label="Shared skills" className="divide-y divide-border">
            {members.map((skill) => (
              <li key={skill.id} className="py-2 first:pt-0 last:pb-0">
                <p className="field-copy break-words font-medium">
                  {skill.title}
                </p>
                <p className="break-all font-mono text-muted-foreground text-sm sm:text-xs">
                  {skill.source}
                </p>
              </li>
            ))}
          </ul>
          <p className="field-copy text-muted-foreground">
            Only this collection’s name and skill references are included.
            Changes won’t sync, and nothing is installed.
          </p>
          {payload.error ? (
            <p role="alert" className="field-copy text-destructive">
              {payload.error}
            </p>
          ) : (
            <details ref={detailsRef}>
              <summary className="touch-target focus-ring cursor-pointer rounded-sm text-muted-foreground hover:text-foreground">
                Collection data
              </summary>
              <label htmlFor={dataId} className="sr-only">
                Collection data to copy
              </label>
              <textarea
                ref={dataRef}
                id={dataId}
                name="collection-data"
                readOnly
                value={payload.text}
                rows={6}
                spellCheck={false}
                className="focus-ring mt-2 w-full resize-y rounded-md border border-control-border bg-muted/40 p-3 font-mono text-base sm:text-xs"
              />
            </details>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
