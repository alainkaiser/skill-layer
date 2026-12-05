import { Button as BaseButton } from '@base-ui/react/button'
import { cn } from '~/lib/cn'

const variants = {
  primary:
    'rounded-full border-transparent bg-primary text-primary-foreground hover:bg-primary-hover',
  secondary: 'rounded-full border-foreground/15 bg-transparent hover:bg-muted',
  ghost:
    'rounded-lg border-transparent bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground',
}

type Props = Omit<BaseButton.Props, 'className'> & {
  variant?: keyof typeof variants
  size?: 'default' | 'small' | 'icon'
  className?: string
}

export function buttonClassName({
  variant = 'secondary',
  size = 'default',
}: {
  variant?: keyof typeof variants
  size?: Props['size']
} = {}) {
  return cn(
    'touch-target focus-ring inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap border font-medium text-sm transition-[color,background-color,border-color,scale] duration-150 ease-out active:not-data-disabled:scale-[0.97] data-disabled:cursor-not-allowed data-disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100 [&_svg]:size-4 [&_svg]:shrink-0',
    variants[variant],
    size === 'default'
      ? 'h-9.5 px-4'
      : size === 'small'
        ? 'h-8 px-3'
        : 'size-8 rounded-full',
  )
}

export function Button({
  variant = 'secondary',
  size = 'default',
  className,
  ...props
}: Props) {
  return (
    <BaseButton
      type="button"
      className={cn(buttonClassName({ variant, size }), className)}
      {...props}
    />
  )
}
