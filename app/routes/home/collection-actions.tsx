import { Menu } from '@base-ui/react/menu'
import { Ellipsis, Pencil, Share2, Trash2 } from 'lucide-react'
import { type RefObject, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'
import { ConfirmDialog } from '~/components/ui/confirm-dialog'
import type { Collection, Skill } from '~/data/library'
import { CollectionNameDialog } from './collection-name-dialog'
import { ShareCollectionDialog } from './share-collection-dialog'

export function CollectionActions({
  collection,
  collections,
  skills,
  deletedFocusRef,
  onRename,
  onDelete,
}: {
  collection: Collection
  collections: Collection[]
  skills: Skill[]
  deletedFocusRef: RefObject<HTMLButtonElement | null>
  onRename: (id: string, name: string) => Promise<boolean>
  onDelete: (id: string) => Promise<boolean>
}) {
  const [dialog, setDialog] = useState<'rename' | 'delete' | 'share' | null>(
    null,
  )
  const triggerRef = useRef<HTMLButtonElement>(null)
  const openingDialog = useRef(false)
  function openDialog(kind: 'rename' | 'delete' | 'share') {
    openingDialog.current = true
    setDialog(kind)
  }
  return (
    <>
      <Menu.Root
        onOpenChange={(open) => {
          if (open) openingDialog.current = false
        }}
      >
        <Menu.Trigger
          ref={triggerRef}
          render={<Button variant="ghost" size="icon" />}
          aria-label={`Actions for ${collection.name}`}
          title="Collection actions"
          className="mx-1 pointer-coarse:mx-2 shrink-0 hover:bg-current/10 data-popup-open:bg-current/10"
        >
          <Ellipsis aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner
            side="bottom"
            align="end"
            sideOffset={4}
            className="z-30"
          >
            <Menu.Popup
              finalFocus={() => !openingDialog.current}
              className="min-w-40 origin-(--transform-origin) rounded-lg bg-background p-1 shadow-pop outline-none ring-1 ring-border transition-[opacity,scale] duration-150 ease-[var(--ease-out-expo)] data-ending-style:scale-95 data-starting-style:scale-95 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none"
            >
              <Menu.Item
                onClick={() => openDialog('share')}
                className="flex min-h-9 pointer-coarse:min-h-12 cursor-pointer items-center gap-2 rounded px-2.5 text-sm outline-none data-highlighted:bg-muted"
              >
                <Share2 className="size-4" aria-hidden="true" /> Share
                collection…
              </Menu.Item>
              <Menu.Item
                onClick={() => openDialog('rename')}
                className="flex min-h-9 pointer-coarse:min-h-12 cursor-pointer items-center gap-2 rounded px-2.5 text-sm outline-none data-highlighted:bg-muted"
              >
                <Pencil className="size-4" aria-hidden="true" /> Rename…
              </Menu.Item>
              <Menu.Separator className="my-1 h-px bg-border" />
              <Menu.Item
                onClick={() => openDialog('delete')}
                className="flex min-h-9 pointer-coarse:min-h-12 cursor-pointer items-center gap-2 rounded px-2.5 text-destructive text-sm outline-none data-highlighted:bg-destructive/10"
              >
                <Trash2 className="size-4" aria-hidden="true" /> Delete…
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {dialog === 'share' && (
        <ShareCollectionDialog
          collection={collection}
          skills={skills}
          finalFocus={triggerRef}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'rename' && (
        <CollectionNameDialog
          collection={collection}
          collections={collections}
          finalFocus={triggerRef}
          onClose={() => setDialog(null)}
          onSave={async (name) => {
            const saved = await onRename(collection.id, name)
            if (saved) setDialog(null)
            return saved
          }}
        />
      )}
      {dialog === 'delete' && (
        <ConfirmDialog
          title={`Delete “${collection.name}”?`}
          description="Only the collection will be deleted. Its skills will stay in your library and in any other collections. Your current selection will stay the same."
          confirmLabel="Delete collection"
          pendingLabel="Deleting…"
          triggerRef={triggerRef}
          removedFocusRef={deletedFocusRef}
          onClose={() => setDialog(null)}
          onConfirm={() => onDelete(collection.id)}
        />
      )}
    </>
  )
}
