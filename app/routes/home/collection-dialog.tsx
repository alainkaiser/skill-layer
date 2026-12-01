import { type RefObject, useId, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'
import { Checkbox } from '~/components/ui/checkbox'
import { Dialog, DialogClose, DialogContent } from '~/components/ui/dialog'
import {
  Field,
  FieldError,
  FieldLabel,
  Form,
  Input,
} from '~/components/ui/field'
import type { Collection, Skill } from '~/data/library'

export function CollectionChoices({
  collections,
  chosen,
  onChange,
  disabled = false,
  optional = true,
}: {
  collections: Collection[]
  chosen: string[]
  onChange: (ids: string[]) => void
  disabled?: boolean
  optional?: boolean
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="field-copy mb-2 font-medium">
        Collections{' '}
        {optional && (
          <span className="font-normal text-muted-foreground">· optional</span>
        )}
      </legend>
      <div className="flex flex-wrap gap-2">
        {collections.map((collection) => (
          <label
            key={collection.id}
            htmlFor={`collection-${collection.id}`}
            className="flex min-h-9.5 pointer-coarse:min-h-12 max-w-full cursor-pointer items-center gap-2.5 rounded-md border border-border py-1.5 pr-3 pl-2 has-data-checked:border-primary/30 has-data-checked:bg-accent has-data-checked:text-accent-foreground"
          >
            <Checkbox
              id={`collection-${collection.id}`}
              disabled={disabled}
              checked={chosen.includes(collection.id)}
              onCheckedChange={(checked) =>
                onChange(
                  checked
                    ? [...chosen, collection.id]
                    : chosen.filter((id) => id !== collection.id),
                )
              }
            />
            <span className="field-copy min-w-0 break-words">
              {collection.name}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function OrganizeDialog({
  target,
  collections,
  onSave,
  onCreate,
  onClose,
  finalFocus,
  fallbackFocusRef,
}: {
  target:
    | { kind: 'skill'; skill: Skill }
    | { kind: 'selection'; skills: Skill[]; outside: number }
  collections: Collection[]
  onSave: (ids: string[]) => Promise<boolean>
  onCreate: (name: string) => Promise<boolean>
  onClose: () => void
  finalFocus: HTMLButtonElement | null
  fallbackFocusRef: RefObject<HTMLInputElement | null>
}) {
  const formId = useId()
  const [pending, setPending] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const nameRef = useRef<HTMLInputElement>(null)
  const [showAll, setShowAll] = useState(false)
  const [chosen, setChosen] = useState(
    target.kind === 'skill' ? target.skill.collections : [],
  )
  const adding = target.kind === 'selection'
  const creating = collections.length === 0
  return (
    <Dialog
      defaultOpen
      onOpenChange={(open, event) => {
        if (pending) event.cancel()
        else if (!open) onClose()
      }}
    >
      <DialogContent
        title={
          target.kind === 'skill'
            ? `Collections for ${target.skill.title}`
            : `Add ${target.skills.length} ${target.skills.length === 1 ? 'skill' : 'skills'} to collections`
        }
        description={
          adding
            ? `${target.kind === 'selection' && target.outside ? `Applies to all ${target.skills.length} selected skills, including ${target.outside} outside this view.` : 'Applies to the selected skills.'} Existing collections are kept.`
            : 'Changes apply only to this skill.'
        }
        busy={pending}
        initialFocus={(type) =>
          creating && type !== 'touch' ? nameRef.current : true
        }
        finalFocus={() =>
          finalFocus?.isConnected ? finalFocus : fallbackFocusRef.current
        }
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose disabled={pending} render={<Button variant="ghost" />}>
              Cancel
            </DialogClose>
            <Button
              type="submit"
              form={formId}
              variant="primary"
              disabled={pending || (adding && !creating && !chosen.length)}
              focusableWhenDisabled={pending}
            >
              {pending
                ? 'Saving…'
                : creating
                  ? 'Create and add'
                  : adding
                    ? 'Add to collections'
                    : 'Save changes'}
            </Button>
          </div>
        }
      >
        <Form
          id={formId}
          onFormSubmit={async () => {
            if (pending || (adding && !creating && !chosen.length)) return
            if (creating && !name.trim()) {
              setError('Give your collection a name.')
              return
            }
            setPending(true)
            try {
              if (creating) await onCreate(name.trim())
              else await onSave(chosen)
            } finally {
              setPending(false)
            }
          }}
        >
          {target.kind === 'selection' && (
            <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-sm">
              <ul aria-label="Selected skills" className="contents">
                {(showAll ? target.skills : target.skills.slice(0, 8)).map(
                  (skill) => (
                    <li
                      key={skill.id}
                      className="max-w-full break-words rounded bg-muted/70 px-2 py-1"
                    >
                      {skill.title}
                    </li>
                  ),
                )}
              </ul>
              {target.skills.length > 8 && (
                <Button
                  variant="ghost"
                  size="small"
                  className="h-7"
                  aria-expanded={showAll}
                  onClick={() => setShowAll(!showAll)}
                >
                  {showAll ? 'Show fewer' : `+${target.skills.length - 8} more`}
                </Button>
              )}
            </div>
          )}
          {creating ? (
            <div className="space-y-3">
              <p className="field-copy text-muted-foreground">
                Create your first collection to group{' '}
                {adding ? 'these skills' : 'this skill'}.
              </p>
              <Field name="name" invalid={!!error}>
                <FieldLabel>Collection name</FieldLabel>
                <Input
                  ref={nameRef}
                  value={name}
                  onValueChange={(value) => {
                    setName(value)
                    setError('')
                  }}
                  placeholder="e.g. Frontend"
                  required
                  maxLength={60}
                  disabled={pending}
                />
                <FieldError match={!!error}>
                  {error || 'Give your collection a name.'}
                </FieldError>
              </Field>
            </div>
          ) : (
            <CollectionChoices
              collections={collections}
              chosen={chosen}
              onChange={setChosen}
              disabled={pending}
              optional={!adding}
            />
          )}
        </Form>
      </DialogContent>
    </Dialog>
  )
}
