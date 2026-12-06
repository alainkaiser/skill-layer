import {
  ArchiveRestore,
  Bookmark,
  ChevronDown,
  Download,
  FileDown,
  Folder,
  Inbox,
  LogOut,
  Plus,
  ScanSearch,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '~/components/ui/button'
import { ConfirmDialog } from '~/components/ui/confirm-dialog'
import { Wordmark } from '~/components/ui/wordmark'
import type { Collection, LibraryDocument, Skill, View } from '~/data/library'
import { exportLibrary } from '~/lib/api'
import { cn } from '~/lib/cn'
import { MAX_LIBRARY_BYTES, parseLibrary } from '../../../shared/library-schema'
import { CollectionActions } from './collection-actions'

function itemClass(current = false) {
  return cn(
    'flex h-10 items-center rounded-lg font-medium text-sm transition-colors duration-150 ease-out md:h-9',
    current
      ? 'bg-accent text-accent-foreground'
      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
  )
}

type Props = {
  account: { id: string; name: string }
  onRestore: (document: LibraryDocument) => Promise<boolean>
  skills: Skill[]
  collections: Collection[]
  view: View
  onView: (view: View) => void
  onCreateCollection: () => void
  onImportCollection: (trigger: HTMLButtonElement) => void
  onRenameCollection: (id: string, name: string) => Promise<boolean>
  onDeleteCollection: (id: string) => Promise<boolean>
}

export function Sidebar({
  account,
  onRestore,
  skills,
  collections,
  view,
  onView,
  onCreateCollection,
  onImportCollection,
  onRenameCollection,
  onDeleteCollection,
}: Props) {
  const [expanded, setExpanded] = useState(false)
  const [restore, setRestore] = useState<LibraryDocument | null>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const restoreRef = useRef<HTMLButtonElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const homeRef = useRef<HTMLButtonElement>(null)
  function navigate(next: View) {
    onView(next)
    if (expanded) {
      setExpanded(false)
      toggleRef.current?.focus()
    }
  }
  const links = [
    { kind: 'all', label: 'All skills', icon: Bookmark, count: skills.length },
    {
      kind: 'unsorted',
      label: 'Unsorted',
      icon: Inbox,
      count: skills.filter((skill) => !skill.collections.length).length,
    },
  ] satisfies {
    kind: 'all' | 'unsorted'
    label: string
    icon: typeof Bookmark
    count: number
  }[]
  return (
    <aside className="shrink-0 border-border border-b bg-canvas max-md:max-h-[65dvh] max-md:overflow-y-auto md:flex md:w-60 md:flex-col md:border-r md:border-b-0">
      <div className="flex h-16 items-center justify-between px-5 md:h-[92px]">
        <button
          ref={homeRef}
          type="button"
          onClick={() => navigate({ kind: 'all' })}
          className="focus-ring rounded-sm text-left"
        >
          <Wordmark className="block text-xl" />
          <span className="mt-0.5 hidden text-muted-foreground text-xs md:block">
            Your personal skill library
          </span>
        </button>
        <Button
          ref={toggleRef}
          variant="ghost"
          size="small"
          className="md:hidden"
          aria-expanded={expanded}
          aria-controls="library-navigation"
          onClick={() => setExpanded(!expanded)}
        >
          Library{' '}
          <ChevronDown
            aria-hidden="true"
            className={expanded ? 'rotate-180' : ''}
          />
        </Button>
      </div>
      <nav
        id="library-navigation"
        aria-label="Library"
        className={cn(
          'flex-1 pb-5 md:flex md:min-h-0 md:flex-col',
          !expanded && 'hidden',
        )}
      >
        <div className="md:scroll-area px-3 md:-mt-1 md:min-h-0 md:flex-1 md:py-1">
          <div className="space-y-1">
            {links.map(({ kind, label, icon: Icon, count }) => (
              <button
                key={kind}
                type="button"
                onClick={() => navigate({ kind })}
                aria-current={view.kind === kind ? 'page' : undefined}
                className={cn(
                  itemClass(view.kind === kind),
                  'touch-target focus-ring w-full gap-2.5 pointer-coarse:pr-13 pr-11 pl-3 text-left',
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span className="flex-1">{label}</span>
                <span className="text-xs tabular-nums">{count}</span>
              </button>
            ))}
          </div>
          <div className="mt-6 flex pointer-coarse:min-h-12 items-center justify-between pr-1 pl-3">
            <h2 className="font-medium text-muted-foreground text-xs">
              Collections
            </h2>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Create collection"
              title="Create collection"
              onClick={onCreateCollection}
            >
              <Plus aria-hidden="true" />
            </Button>
          </div>
          {collections.length ? (
            <div className="mt-1 space-y-1">
              {collections.map((collection) => {
                const current =
                  view.kind === 'collection' && view.id === collection.id
                return (
                  <div
                    key={collection.id}
                    className={cn(
                      itemClass(current),
                      !current &&
                        'has-data-popup-open:bg-muted has-data-popup-open:text-foreground',
                    )}
                  >
                    <button
                      type="button"
                      data-collection={collection.id}
                      onClick={() =>
                        navigate({ kind: 'collection', id: collection.id })
                      }
                      aria-current={current ? 'page' : undefined}
                      className="touch-target focus-ring flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-lg pr-1 pl-3 text-left"
                    >
                      <Folder className="size-4 shrink-0" aria-hidden="true" />
                      <span
                        className="min-w-0 flex-1 truncate"
                        title={collection.name}
                      >
                        {collection.name}
                      </span>
                      <span className="text-xs tabular-nums">
                        {
                          skills.filter((skill) =>
                            skill.collections.includes(collection.id),
                          ).length
                        }
                      </span>
                    </button>
                    <CollectionActions
                      collection={collection}
                      collections={collections}
                      skills={skills}
                      deletedFocusRef={homeRef}
                      onRename={onRenameCollection}
                      onDelete={onDeleteCollection}
                    />
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="mt-2 px-3 text-muted-foreground text-sm leading-5">
              A place for the skills
              <br className="hidden md:block" /> you use together.
            </p>
          )}
          <button
            type="button"
            className={cn(
              itemClass(),
              'touch-target focus-ring mt-3 w-full gap-2.5 px-3 text-left',
            )}
            onClick={(event) => onImportCollection(event.currentTarget)}
          >
            <Download className="size-4 shrink-0" aria-hidden="true" /> Import
            collection…
          </button>
          <div className="mt-6 border-border border-t pt-4">
            <button
              type="button"
              onClick={() => navigate({ kind: 'audit' })}
              aria-current={view.kind === 'audit' ? 'page' : undefined}
              className={cn(
                itemClass(view.kind === 'audit'),
                'touch-target focus-ring w-full gap-2.5 px-3 text-left',
              )}
            >
              <ScanSearch className="size-4 shrink-0" aria-hidden="true" />
              Local audit
            </button>
          </div>
        </div>
        <div className="mx-3 mt-6 border-border border-t pt-4 md:mt-5 md:shrink-0">
          <p className="flex h-10 items-center gap-2.5 px-3 text-sm md:h-9">
            <span
              aria-hidden="true"
              className="-mx-1 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground text-xs uppercase"
            >
              {account.name.slice(0, 1)}
            </span>
            <span
              className="min-w-0 truncate text-muted-foreground"
              title={account.name}
            >
              {`Signed in as ${account.name}`}
            </span>
          </p>
          <div className="mt-1 space-y-1">
            <button
              type="button"
              className={cn(
                itemClass(),
                'touch-target focus-ring w-full gap-2.5 px-3 text-left',
              )}
              onClick={async () => {
                try {
                  const url = URL.createObjectURL(
                    await exportLibrary(account.id),
                  )
                  const link = document.createElement('a')
                  link.href = url
                  link.download = 'skill-layer-library.json'
                  link.click()
                  setTimeout(() => URL.revokeObjectURL(url), 1000)
                  toast.success('Library exported as skill-layer-library.json.')
                } catch (error) {
                  toast.error(
                    error instanceof Error
                      ? error.message
                      : 'Your library could not be exported.',
                  )
                }
              }}
            >
              <FileDown className="size-4 shrink-0" aria-hidden="true" /> Export
              library
            </button>
            <button
              ref={restoreRef}
              type="button"
              className={cn(
                itemClass(),
                'touch-target focus-ring w-full gap-2.5 px-3 text-left',
              )}
              onClick={() => fileRef.current?.click()}
            >
              <ArchiveRestore className="size-4 shrink-0" aria-hidden="true" />{' '}
              Restore from file…
            </button>
            <input
              ref={fileRef}
              type="file"
              tabIndex={-1}
              aria-hidden="true"
              accept="application/json,.json"
              className="sr-only"
              onChange={async (event) => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                setRestore(null)
                if (!file) return
                if (file.size > MAX_LIBRARY_BYTES) {
                  toast.error(
                    'This file is larger than 1 MiB, the limit for a library export.',
                  )
                  return
                }
                let value: unknown
                try {
                  value = JSON.parse(await file.text())
                } catch {
                  toast.error(
                    'This file isn’t a Skill Layer library export. Choose the JSON file saved by Export library.',
                  )
                  return
                }
                try {
                  setRestore(parseLibrary(value))
                } catch (error) {
                  toast.error(
                    error instanceof Error
                      ? error.message
                      : 'This library export could not be read.',
                  )
                }
              }}
            />
            <form method="post" action="/auth/logout">
              <input type="hidden" name="account" value={account.id} />
              <button
                type="submit"
                className={cn(
                  itemClass(),
                  'touch-target focus-ring w-full gap-2.5 px-3 text-left',
                )}
              >
                <LogOut className="size-4 shrink-0" aria-hidden="true" /> Sign
                out
              </button>
            </form>
          </div>
          {restore && (
            <ConfirmDialog
              title="Replace your library?"
              description={`Your current library will be replaced with ${restore.skills.length} ${restore.skills.length === 1 ? 'skill' : 'skills'} and ${restore.collections.length} ${restore.collections.length === 1 ? 'collection' : 'collections'} from the file. Export first if you want to keep a copy.`}
              confirmLabel="Replace library"
              pendingLabel="Replacing…"
              triggerRef={restoreRef}
              removedFocusRef={restoreRef}
              onConfirm={async () => {
                const restored = await onRestore(restore)
                if (restored) {
                  setRestore(null)
                  restoreRef.current?.focus()
                }
                return restored
              }}
              onClose={() => setRestore(null)}
            />
          )}
        </div>
      </nav>
    </aside>
  )
}
