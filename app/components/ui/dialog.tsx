import { Dialog as BaseDialog } from '@base-ui/react/dialog'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '~/lib/cn'
import { Button } from './button'

export const Dialog = BaseDialog.Root
export const DialogTrigger = BaseDialog.Trigger
export const DialogClose = BaseDialog.Close

export function DialogContent({
  title,
  description,
  children,
  footer,
  busy = false,
  className,
  ...props
}: Omit<BaseDialog.Popup.Props, 'className' | 'children'> & {
  title: string
  description?: string
  busy?: boolean
  children?: ReactNode
  footer?: ReactNode
  className?: string
}) {
  return (
    <BaseDialog.Portal>
      <BaseDialog.Backdrop className="fixed inset-0 z-40 bg-foreground/25 backdrop-blur-[2px] transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none" />
      <BaseDialog.Popup
        className={cn(
          '-translate-1/2 fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg flex-col overflow-hidden rounded-xl bg-background shadow-xl outline-none ring-1 ring-foreground/10 transition-[opacity,scale] duration-150 data-ending-style:scale-98 data-starting-style:scale-98 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none',
          className,
        )}
        aria-busy={busy}
        {...props}
      >
        <div className="shrink-0 p-5 sm:p-6">
          <BaseDialog.Title className="break-words pr-9 font-semibold text-lg tracking-tight">
            {title}
          </BaseDialog.Title>
          {description && (
            <BaseDialog.Description className="field-copy mt-1 text-muted-foreground">
              {description}
            </BaseDialog.Description>
          )}
        </div>
        <BaseDialog.Close
          render={<Button variant="ghost" size="icon" />}
          className="absolute top-3 right-3 sm:top-4 sm:right-4"
          aria-label="Close dialog"
          disabled={busy}
        >
          <X aria-hidden="true" />
        </BaseDialog.Close>
        {children && (
          <div className="min-h-0 scroll-py-2 overflow-y-auto overscroll-contain px-5 pb-5 sm:px-6 sm:pb-6">
            {children}
          </div>
        )}
        {footer && (
          <div className="shrink-0 border-border border-t bg-canvas/40 px-5 py-4 sm:px-6">
            {footer}
          </div>
        )}
      </BaseDialog.Popup>
    </BaseDialog.Portal>
  )
}
