import { cn } from '~/lib/cn'

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('font-semibold tracking-[-0.04em]', className)}>
      skill layer<span className="text-accent-foreground">.</span>
    </span>
  )
}
