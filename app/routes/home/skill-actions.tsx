import { Menu } from '@base-ui/react/menu'
import {
  ClipboardCopy,
  Ellipsis,
  FolderMinus,
  Folders,
  Trash2,
} from 'lucide-react'
import { type RefObject, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '~/components/ui/button'
import { ConfirmDialog } from '~/components/ui/confirm-dialog'
import type { Collection, Skill } from '~/data/library'
import { skillCommands } from '~/lib/commands'

export function SkillActions({
  skill,
  collection,
  fallbackFocusRef,
  onOrganize,
  onRemoveMembership,
  onRemoveSkill,
}: {
  skill: Skill
  collection?: Collection
  fallbackFocusRef: RefObject<HTMLInputElement | null>
  onOrganize: (skill: Skill, trigger: HTMLButtonElement | null) => void
  onRemoveMembership: (skill: Skill, collectionId: string) => Promise<void>
  onRemoveSkill: (id: string) => Promise<boolean>
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const openingDialog = useRef(false)
  const [confirming, setConfirming] = useState(false)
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
          aria-label={`Actions for ${skill.title}`}
          title="Skill actions"
          className="-mt-1"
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
              className="min-w-56 max-w-[calc(100vw-2rem)] origin-(--transform-origin) rounded-lg bg-background p-1 shadow-pop outline-none ring-1 ring-border transition-[opacity,scale] duration-150 ease-[var(--ease-out-expo)] data-ending-style:scale-95 data-starting-style:scale-95 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none"
            >
              <Menu.Item
                onClick={async () => {
                  const [command] = skillCommands([skill])
                  if (!command) {
                    toast.error(
                      `${skill.title} has no install command: its install name or source contains characters that can't be quoted safely for every shell.`,
                    )
                    return
                  }
                  try {
                    await navigator.clipboard.writeText(command)
                    toast.success(`Install command for ${skill.title} copied.`)
                  } catch {
                    toast.error(
                      'Clipboard access is unavailable. Use Get commands to select the text.',
                    )
                  }
                }}
                className="flex min-h-9 pointer-coarse:min-h-12 cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-sm outline-none data-highlighted:bg-muted"
              >
                <ClipboardCopy className="size-4 shrink-0" aria-hidden="true" />{' '}
                Copy install command
              </Menu.Item>
              <Menu.Item
                onClick={() => {
                  openingDialog.current = true
                  onOrganize(skill, triggerRef.current)
                }}
                className="flex min-h-9 pointer-coarse:min-h-12 cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-sm outline-none data-highlighted:bg-muted"
              >
                <Folders className="size-4 shrink-0" aria-hidden="true" />{' '}
                Manage collections…
              </Menu.Item>
              {collection && (
                <Menu.Item
                  onClick={() => {
                    void onRemoveMembership(skill, collection.id)
                  }}
                  className="flex min-h-9 pointer-coarse:min-h-12 cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-sm outline-none data-highlighted:bg-muted"
                >
                  <FolderMinus className="size-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 break-words">
                    Remove from {collection.name}
                  </span>
                </Menu.Item>
              )}
              <Menu.Separator className="my-1 h-px bg-border" />
              <Menu.Item
                onClick={() => {
                  openingDialog.current = true
                  setConfirming(true)
                }}
                className="flex min-h-9 pointer-coarse:min-h-12 cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-destructive text-sm outline-none data-highlighted:bg-destructive/10"
              >
                <Trash2 className="size-4 shrink-0" aria-hidden="true" /> Remove
                from library…
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {confirming && (
        <ConfirmDialog
          title={`Remove “${skill.title}”?`}
          description="Removes this reference from your library, all collections, and your current selection. Installed skills are unaffected."
          confirmLabel="Remove from library"
          pendingLabel="Removing…"
          triggerRef={triggerRef}
          removedFocusRef={fallbackFocusRef}
          onClose={() => setConfirming(false)}
          onConfirm={() => onRemoveSkill(skill.id)}
        />
      )}
    </>
  )
}
