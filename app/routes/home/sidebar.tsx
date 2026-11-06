import {
  Bookmark,
  ChevronDown,
  Download,
  Folder,
  Inbox,
  Plus,
  ScanSearch,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '~/components/ui/button'
import type { Collection, LibraryDocument, Skill, View } from '~/data/library'
import { exportLibrary } from '~/lib/api'
import { cn } from '~/lib/cn'
import { MAX_LIBRARY_BYTES, parseLibrary } from '../../../shared/library-schema'
import { CollectionActions } from './collection-actions'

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
  const [restoreError, setRestoreError] = useState('')
  const toggleRef = useRef<HTMLButtonElement>(null)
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
    <aside className="shrink-0 border-border border-b bg-canvas max-md:max-h-[65dvh] max-md:overflow-y-auto md:flex md:w-52 md:flex-col md:border-r md:border-b-0">
      <div className="flex h-16 items-center justify-between px-5 md:h-[92px]">
        <button
          ref={homeRef}
          type="button"
          onClick={() => navigate({ kind: 'all' })}
          className="focus-ring rounded-sm text-left"
        >
          <span className="block font-semibold text-xl tracking-[-0.04em]">
            skill layer<span className="text-primary">.</span>
          </span>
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
        className={cn('flex-1 px-3 pb-5 md:block', !expanded && 'hidden')}
      >
        <div className="space-y-1">
          {links.map(({ kind, label, icon: Icon, count }) => (
            <button
              key={kind}
              type="button"
              onClick={() => navigate({ kind })}
              aria-current={view.kind === kind ? 'page' : undefined}
              className={cn(
                'touch-target focus-ring flex h-10 w-full items-center gap-2.5 rounded-md pointer-coarse:pr-13 pr-11 pl-3 text-left font-medium md:h-9',
                view.kind === kind
                  ? 'bg-accent text-accent-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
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
            {collections.map((collection) => (
              <div
                key={collection.id}
                className={cn(
                  'flex pointer-coarse:min-h-12 items-center rounded-md font-medium',
                  view.kind === 'collection' && view.id === collection.id
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground',
                )}
              >
                <button
                  type="button"
                  data-collection={collection.id}
                  onClick={() =>
                    navigate({ kind: 'collection', id: collection.id })
                  }
                  aria-current={
                    view.kind === 'collection' && view.id === collection.id
                      ? 'page'
                      : undefined
                  }
                  className="focus-ring flex min-h-10 pointer-coarse:min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-md py-1.5 pr-1 pl-3 text-left hover:bg-muted/60 hover:text-foreground md:min-h-9"
                >
                  <Folder className="size-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 break-words">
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
            ))}
          </div>
        ) : (
          <p className="mt-2 px-3 text-muted-foreground text-sm leading-5">
            A place for the skills
            <br className="hidden md:block" /> you use together.
          </p>
        )}
        <Button
          variant="ghost"
          size="small"
          className="mt-3 w-full justify-start"
          onClick={(event) => onImportCollection(event.currentTarget)}
        >
          <Download aria-hidden="true" /> Import collection…
        </Button>
        <div className="mt-6 border-border border-t pt-4">
          <button
            type="button"
            onClick={() => navigate({ kind: 'audit' })}
            aria-current={view.kind === 'audit' ? 'page' : undefined}
            className={cn(
              'touch-target focus-ring flex h-10 w-full items-center gap-2.5 rounded-md px-3 text-left font-medium md:h-9',
              view.kind === 'audit'
                ? 'bg-accent text-accent-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <ScanSearch className="size-4 shrink-0" aria-hidden="true" />
            Local audit
          </button>
        </div>
        <div className="mt-6 border-border border-t px-3 pt-4 text-sm">
          <p>Signed in as {account.name}</p>
          <button
            type="button"
            className="mt-2 block underline"
            onClick={async () => {
              try {
                const url = URL.createObjectURL(await exportLibrary(account.id))
                const link = document.createElement('a')
                link.href = url
                link.download = 'skill-layer-library.json'
                link.click()
                setTimeout(() => URL.revokeObjectURL(url), 1000)
              } catch (error) {
                toast.error(
                  error instanceof Error
                    ? error.message
                    : 'Your library could not be exported.',
                )
              }
            }}
          >
            Export library
          </button>
          <label className="mt-2 block cursor-pointer underline">
            Choose library to restore
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={async (event) => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                setRestore(null)
                setRestoreError('')
                if (!file) return
                try {
                  if (file.size > MAX_LIBRARY_BYTES)
                    throw new Error('The file exceeds the 1 MiB limit.')
                  setRestore(parseLibrary(JSON.parse(await file.text())))
                } catch (error) {
                  setRestoreError(
                    error instanceof Error
                      ? error.message
                      : 'Invalid library file.',
                  )
                }
              }}
            />
          </label>
          {restoreError && <p role="alert">{restoreError}</p>}
          {restore && (
            <div className="mt-2">
              <p>
                Replace your library with {restore.skills.length} skills and{' '}
                {restore.collections.length} collections?
              </p>
              <button
                type="button"
                className="mt-1 underline"
                onClick={async () => {
                  if (await onRestore(restore)) setRestore(null)
                }}
              >
                Confirm replacement
              </button>
              <button
                type="button"
                className="ml-3 underline"
                onClick={() => setRestore(null)}
              >
                Cancel
              </button>
            </div>
          )}
          <form method="post" action="/auth/logout">
            <input type="hidden" name="account" value={account.id} />
            <button type="submit" className="mt-2 underline">
              Sign out
            </button>
          </form>
        </div>
      </nav>
    </aside>
  )
}
