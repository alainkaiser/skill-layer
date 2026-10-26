import { Field as BaseField } from '@base-ui/react/field'
import { Form as BaseForm } from '@base-ui/react/form'
import { Input as BaseInput } from '@base-ui/react/input'
import { cn } from '~/lib/cn'

type WithClassName<Props> = Omit<Props, 'className'> & { className?: string }

export function Form({ className, ...props }: WithClassName<BaseForm.Props>) {
  return (
    <BaseForm className={cn('flex flex-col gap-4', className)} {...props} />
  )
}

export function Field({
  className,
  ...props
}: WithClassName<BaseField.Root.Props>) {
  return (
    <BaseField.Root
      className={cn('flex flex-col gap-1.5', className)}
      {...props}
    />
  )
}

export function FieldLabel({
  className,
  ...props
}: WithClassName<BaseField.Label.Props>) {
  return (
    <BaseField.Label
      className={cn('field-copy font-medium', className)}
      {...props}
    />
  )
}

export function FieldError({
  className,
  ...props
}: WithClassName<BaseField.Error.Props>) {
  return (
    <BaseField.Error
      className={cn('field-copy text-destructive', className)}
      {...props}
    />
  )
}

export function Input({ className, ...props }: WithClassName<BaseInput.Props>) {
  return (
    <BaseInput
      className={cn(
        'focus-ring h-9.5 w-full min-w-0 rounded-md border border-control-border bg-background px-3 text-base placeholder:text-muted-foreground data-invalid:border-destructive sm:text-sm',
        className,
      )}
      {...props}
    />
  )
}
