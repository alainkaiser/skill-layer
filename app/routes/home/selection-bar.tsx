import { Trash2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Button } from '~/components/ui/button'

export function SelectionBar({
  selected,
  outside,
  onClear,
  onReview,
  onAddToCollections,
  onRemove,
}: {
  selected: number
  outside: number
  onClear: () => void
  onReview: (trigger: HTMLButtonElement) => void
  onAddToCollections: (trigger: HTMLButtonElement) => void
  onRemove: (trigger: HTMLButtonElement) => void
}) {
  const barRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const measure = () =>
      document.documentElement.style.setProperty(
        '--selection-bar-height',
        `${bar.getBoundingClientRect().height}px`,
      )
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    return () => {
      observer.disconnect()
      document.documentElement.style.removeProperty('--selection-bar-height')
    }
  }, [])
  return (
    <footer
      ref={barRef}
      className="selection-rise border-primary/20 border-t bg-canvas/60 py-3"
    >
      <div className="library-container flex flex-wrap items-center justify-between gap-x-3 gap-y-3">
        <div className="flex w-full items-center justify-between gap-3 sm:w-auto sm:flex-1 sm:justify-start">
          <p role="status" className="field-copy">
            <span className="font-medium tabular-nums">
              {selected} {selected === 1 ? 'skill' : 'skills'} selected
            </span>
            {outside > 0 && (
              <span className="text-muted-foreground">
                {' '}
                · {outside} outside this view
              </span>
            )}
          </p>
          <Button variant="ghost" size="small" onClick={onClear}>
            Clear selection
          </Button>
        </div>
        <div className="ml-auto flex w-full gap-2 sm:w-auto">
          <Button
            className="px-2.5 sm:px-3.5"
            onClick={(event) => onRemove(event.currentTarget)}
          >
            <Trash2 aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Remove…</span>
          </Button>
          <Button
            className="flex-1 px-2 sm:flex-none sm:px-3.5"
            onClick={(event) => onAddToCollections(event.currentTarget)}
          >
            Add to collections…
          </Button>
          <Button
            className="flex-1 px-2 sm:flex-none sm:px-3.5"
            variant="primary"
            onClick={(event) => onReview(event.currentTarget)}
          >
            Get commands
          </Button>
        </div>
      </div>
    </footer>
  )
}
