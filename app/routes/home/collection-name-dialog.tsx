import { type RefObject, useId, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'
import { Dialog, DialogClose, DialogContent } from '~/components/ui/dialog'
import {
  Field,
  FieldError,
  FieldLabel,
  Form,
  Input,
} from '~/components/ui/field'
import type { Collection } from '~/data/library'

export function CollectionNameDialog({
  collection,
  collections,
  finalFocus,
  onSave,
  onClose,
}: {
  collection?: Collection
  collections: Collection[]
  finalFocus?: RefObject<HTMLButtonElement | null>
  onSave: (name: string) => Promise<boolean>
  onClose: () => void
}) {
  const [name, setName] = useState(collection?.name ?? '')
  const [error, setError] = useState('')
  const formId = useId()
  const [pending, setPending] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <Dialog
      defaultOpen
      onOpenChange={(open, event) => {
        if (pending) event.cancel()
        else if (!open) onClose()
      }}
    >
      <DialogContent
        title={collection ? 'Rename collection' : 'Create collection'}
        description={
          collection ? undefined : 'Keep skills you use together in one place.'
        }
        initialFocus={(type) => {
          if (type === 'touch') return true
          if (collection)
            requestAnimationFrame(() => inputRef.current?.select())
          return inputRef.current
        }}
        finalFocus={finalFocus}
        busy={pending}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose disabled={pending} render={<Button variant="ghost" />}>
              Cancel
            </DialogClose>
            <Button
              type="submit"
              form={formId}
              variant="primary"
              disabled={pending}
              focusableWhenDisabled={pending}
            >
              {pending
                ? 'Saving…'
                : collection
                  ? 'Save changes'
                  : 'Create collection'}
            </Button>
          </div>
        }
      >
        <Form
          id={formId}
          onFormSubmit={async () => {
            if (pending) return
            const clean = name.trim()
            if (!clean) {
              setError('Give your collection a name.')
              return
            }
            if (
              collections.some(
                (item) =>
                  item.id !== collection?.id &&
                  item.name.toLowerCase() === clean.toLowerCase(),
              )
            ) {
              setError('A collection with this name already exists.')
              return
            }
            setPending(true)
            try {
              await onSave(clean)
            } finally {
              setPending(false)
            }
          }}
        >
          <Field name="name" invalid={!!error}>
            <FieldLabel>Collection name</FieldLabel>
            <Input
              ref={inputRef}
              disabled={pending}
              value={name}
              onValueChange={(value) => {
                setName(value)
                setError('')
              }}
              placeholder="e.g. Frontend"
              required
              maxLength={60}
            />
            <FieldError match={!!error}>
              {error || 'Give your collection a name.'}
            </FieldError>
          </Field>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
