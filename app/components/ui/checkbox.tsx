import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox'
import { Check, Minus } from 'lucide-react'
import { cn } from '~/lib/cn'

export function Checkbox({
  className,
  ...props
}: Omit<BaseCheckbox.Root.Props, 'className'> & { className?: string }) {
  return (
    <BaseCheckbox.Root
      className={cn(
        'group touch-target focus-ring flex size-5 shrink-0 items-center justify-center rounded-sm border border-control-border bg-background transition-colors duration-100 data-checked:border-primary data-indeterminate:border-primary data-checked:bg-primary data-indeterminate:bg-primary data-checked:text-primary-foreground data-indeterminate:text-primary-foreground data-disabled:opacity-40 motion-reduce:transition-none sm:size-4',
        className,
      )}
      {...props}
    >
      <BaseCheckbox.Indicator className="check-pop">
        <Check
          className="size-4 group-data-indeterminate:hidden sm:size-3.5"
          strokeWidth={2.5}
          aria-hidden="true"
        />
        <Minus
          className="hidden size-4 group-data-indeterminate:block sm:size-3.5"
          strokeWidth={2.5}
          aria-hidden="true"
        />
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  )
}
