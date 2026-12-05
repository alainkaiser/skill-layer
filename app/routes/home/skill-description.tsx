import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { cn } from '~/lib/cn'

export function SkillDescription({
  name,
  description,
  metadata,
}: {
  name: string
  description: string
  metadata?: ReactNode
}) {
  const id = useId()
  const textRef = useRef<HTMLParagraphElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [truncated, setTruncated] = useState(false)

  useEffect(() => {
    const element = textRef.current
    if (!element || expanded) return
    const measure = () =>
      setTruncated(
        description.length > 0 &&
          element.scrollHeight > element.clientHeight + 1,
      )
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [description, expanded])

  return (
    <div className="mt-0.5 sm:mt-0">
      <p
        ref={textRef}
        id={id}
        className={cn(
          'field-copy max-w-[64ch] break-words text-muted-foreground',
          !expanded && 'line-clamp-2',
        )}
      >
        {description}
      </p>
      {(metadata || expanded || truncated) && (
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
          {metadata}
          {(expanded || truncated) && (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={id}
              aria-label={`Show ${expanded ? 'less' : 'more'} description for ${name}`}
              onClick={() => setExpanded((value) => !value)}
              className="focus-ring min-h-6 pointer-coarse:min-h-10 shrink-0 rounded-sm text-muted-foreground text-sm underline decoration-muted-foreground/40 underline-offset-2 hover:text-accent-foreground sm:text-xs"
            >
              {expanded ? 'Show less' : 'Show more'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
