import { Check, ChevronRight, Copy, Link } from 'lucide-react'
import { type RefObject, useId, useMemo, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'
import { Dialog, DialogContent } from '~/components/ui/dialog'
import { Path } from '~/components/ui/path'
import type { Collection, Skill } from '~/data/library'
import { collectionLink } from '../../../shared/collection-link'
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
  const [copied, setCopied] = useState<'link' | 'data' | null>(null)
  const [copyError, setCopyError] = useState('')
  const dataRef = useRef<HTMLTextAreaElement>(null)
  const detailsRef = useRef<HTMLDetailsElement>(null)
  const linkRef = useRef<HTMLButtonElement>(null)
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
  async function copy(kind: 'link' | 'data') {
    try {
      if (kind === 'link' && typeof ClipboardItem !== 'undefined')
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': collectionLink(
              window.location.origin,
              payload.text,
            ).then((link) => new Blob([link], { type: 'text/plain' })),
          }),
        ])
      else
        await navigator.clipboard.writeText(
          kind === 'link'
            ? await collectionLink(window.location.origin, payload.text)
            : payload.text,
        )
      setCopied(kind)
      setCopyError('')
      setTimeout(() => setCopied(null), 1800)
    } catch {
      setCopied(null)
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
        description="Send a link to someone using Skill Layer. They preview the collection before adding a copy to their library."
        initialFocus={(type) =>
          type === 'touch' || !linkRef.current || linkRef.current.disabled
            ? true
            : linkRef.current
        }
        finalFocus={finalFocus}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            {copyError && (
              <p role="alert" className="field-copy w-full text-destructive">
                {copyError}
              </p>
            )}
            <Button
              variant="ghost"
              disabled={!payload.text}
              onClick={() => copy('data')}
            >
              {copied === 'data' ? (
                <Check aria-hidden="true" />
              ) : (
                <Copy aria-hidden="true" />
              )}
              <span aria-live="polite">
                {copied === 'data' ? 'Copied' : 'Copy as text'}
              </span>
            </Button>
            <Button
              ref={linkRef}
              variant="primary"
              disabled={!payload.text}
              onClick={() => copy('link')}
            >
              {copied === 'link' ? (
                <Check aria-hidden="true" />
              ) : (
                <Link aria-hidden="true" />
              )}
              <span aria-live="polite">
                {copied === 'link' ? 'Link copied' : 'Copy link'}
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
                <p className="wrap-anywhere font-mono text-muted-foreground text-sm sm:text-xs">
                  <Path value={skill.source} />
                </p>
              </li>
            ))}
          </ul>
          <p className="field-copy text-muted-foreground">
            The link carries only this collection’s name and skill references.
            Changes won’t sync, and nothing is installed.
          </p>
          {payload.error ? (
            <p role="alert" className="field-copy text-destructive">
              {payload.error}
            </p>
          ) : (
            <details ref={detailsRef} className="group/data">
              <summary className="touch-target focus-ring flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 transition-transform duration-150 group-open/data:rotate-90 motion-reduce:transition-none"
                />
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
                className="focus-ring mt-2 w-full resize-none rounded-md border border-control-border bg-muted/40 p-3 font-mono text-base sm:text-xs"
              />
            </details>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
