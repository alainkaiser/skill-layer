import { Check, ClipboardCopy } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'

/** Copies a prompt for the user's own agent. Nothing is sent or run. */
export function CopyPrompt({ prompt }: { prompt: () => string }) {
  const [copied, setCopied] = useState(false)
  const [fallback, setFallback] = useState('')
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const fieldId = useId()
  useEffect(() => {
    if (!fallback) return
    fieldRef.current?.focus()
    fieldRef.current?.select()
  }, [fallback])
  async function copy() {
    const text = prompt()
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setFallback('')
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
      setFallback(text)
    }
  }
  return (
    <>
      <Button size="small" onClick={copy}>
        {copied ? (
          <Check aria-hidden="true" className="text-accent-foreground" />
        ) : (
          <ClipboardCopy aria-hidden="true" />
        )}
        <span aria-live="polite">{copied ? 'Copied' : 'Copy fix prompt'}</span>
      </Button>
      {fallback && (
        <div className="w-full space-y-2">
          <p role="alert" className="text-destructive">
            Clipboard access is unavailable. Copy the selected prompt below.
          </p>
          <label htmlFor={fieldId} className="sr-only">
            Fix prompt to copy
          </label>
          <textarea
            ref={fieldRef}
            id={fieldId}
            readOnly
            value={fallback}
            rows={8}
            spellCheck={false}
            className="focus-ring w-full resize-none rounded-md border border-control-border bg-muted/40 p-3 font-mono text-base sm:text-xs"
          />
        </div>
      )}
    </>
  )
}
