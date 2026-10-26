import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox'
import { Check } from 'lucide-react'
import { cn } from '~/lib/cn'

export function Checkbox({
  className,
  ...props
}: Omit<BaseCheckbox.Root.Props, 'className'> & { className?: string }) {
  return (
    <BaseCheckbox.Root
      className={cn(
        'touch-target focus-ring flex size-5 shrink-0 items-center justify-center rounded-sm border border-control-border bg-background data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground data-disabled:opacity-40 sm:size-4',
        className,
      )}
      {...props}
    >
      <BaseCheckbox.Indicator>
        <Check
          className="size-4 sm:size-3.5"
          strokeWidth={2.5}
          aria-hidden="true"
        />
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  )
}
