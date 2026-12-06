import { AlertDialog } from '@base-ui/react/alert-dialog'
import { type RefObject, useRef, useState } from 'react'
import { Button } from './button'
import { DialogClose, DialogContent } from './dialog'

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  pendingLabel,
  triggerRef,
  removedFocusRef,
  onConfirm,
  onClose,
}: {
  title: string
  description: string
  confirmLabel: string
  pendingLabel: string
  triggerRef: RefObject<HTMLElement | null>
  removedFocusRef: RefObject<HTMLElement | null>
  onConfirm: () => Promise<boolean>
  onClose: () => void
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmed = useRef(false)
  const [pending, setPending] = useState(false)
  return (
    <AlertDialog.Root
      defaultOpen
      onOpenChange={(open, event) => {
        if (pending) event.cancel()
        else if (!open) onClose()
      }}
    >
      <DialogContent
        title={title}
        description={description}
        initialFocus={cancelRef}
        busy={pending}
        finalFocus={() =>
          confirmed.current ? removedFocusRef.current : triggerRef.current
        }
        className="max-w-md"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose
              disabled={pending}
              render={<Button ref={cancelRef} variant="ghost" />}
            >
              Cancel
            </DialogClose>
            <Button
              disabled={pending}
              focusableWhenDisabled={pending}
              className="border-destructive/30 bg-destructive/15 text-destructive hover:bg-destructive/25"
              onClick={async () => {
                setPending(true)
                confirmed.current = true
                try {
                  if (!(await onConfirm())) confirmed.current = false
                } finally {
                  setPending(false)
                }
              }}
            >
              {pending ? pendingLabel : confirmLabel}
            </Button>
          </div>
        }
      />
    </AlertDialog.Root>
  )
}
