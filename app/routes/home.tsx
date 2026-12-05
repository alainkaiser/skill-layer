import { useEffect, useRef, useState } from 'react'
import { data } from 'react-router'
import { toast } from 'sonner'
import { Button, buttonClassName } from '~/components/ui/button'
import { ConfirmDialog } from '~/components/ui/confirm-dialog'
import type { Collection, LibraryDocument, Skill, View } from '~/data/library'
import { verifyAccount } from '~/lib/api'
import { cn } from '~/lib/cn'
import { UNCONFIRMED_SAVE_MESSAGE, useLibrary } from '~/lib/use-library'
import { authContext } from '~/services/auth.server'
import { readLibrary } from '~/services/library.server'
import {
  linkedCollectionData,
  readCollectionLink,
} from '../../shared/collection-link'
import type { SharedCollection } from '../../shared/collection-sharing'
import type { Route } from './+types/home'
import { AuditIntro } from './home/audit-intro'
import { OrganizeDialog } from './home/collection-dialog'
import { CollectionNameDialog } from './home/collection-name-dialog'
import { CommandsDialog } from './home/commands-dialog'
import { ImportCollectionDialog } from './home/import-collection-dialog'
import { Library } from './home/library'
import { SaveDialog } from './home/save-dialog'
import { SelectionBar } from './home/selection-bar'
import { Sidebar } from './home/sidebar'
import { pendingCollectionKey, Welcome } from './home/welcome'

const description =
  'Save agent skills in collections and copy install commands. Run a local audit to find conflicting skill definitions.'

export function meta({ loaderData }: Route.MetaArgs) {
  const tags = [
    { title: 'Skill Layer | Agent skill library and local audit' },
    { name: 'description', content: description },
  ]
  if (loaderData?.kind !== 'signed-out') return tags
  const url = `${loaderData.origin}/`
  return [
    ...tags,
    { tagName: 'link', rel: 'canonical', href: url },
    { property: 'og:type', content: 'website' },
    { property: 'og:site_name', content: 'Skill Layer' },
    { property: 'og:title', content: 'Save the agent skills you find' },
    { property: 'og:description', content: description },
    { property: 'og:url', content: url },
    { property: 'og:image', content: `${url}og.png` },
    { property: 'og:image:width', content: '1200' },
    { property: 'og:image:height', content: '630' },
    {
      property: 'og:image:alt',
      content:
        'Skill Layer landing page: Save the agent skills you find, with a sign-in button and an example skill library.',
    },
    { name: 'twitter:card', content: 'summary_large_image' },
  ]
}

type Account = { id: string; name: string }

const notices = {
  'sign-in-failed': 'GitHub sign-in was not completed. Try again.',
  'signed-out-locally':
    'You are signed out on this device, but the sign-in service could not be reached.',
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const scope = context.get(authContext)
  let user: Awaited<ReturnType<typeof scope.currentUser>>
  try {
    user = await scope.currentUser()
  } catch (error) {
    if (!(error instanceof Response)) throw error
    return data(
      { kind: 'session-unverified' as const, message: await error.text() },
      { status: error.status },
    )
  }
  if (!user) {
    const notice = new URL(request.url).searchParams.get('notice')
    return {
      kind: 'signed-out' as const,
      origin: scope.origin,
      notice:
        notice && Object.hasOwn(notices, notice)
          ? notices[notice as keyof typeof notices]
          : null,
    }
  }
  const account: Account = {
    id: user.id,
    name:
      typeof user.user_metadata?.user_name === 'string'
        ? user.user_metadata.user_name
        : user.id,
  }
  try {
    return {
      kind: 'ready' as const,
      account,
      library: await readLibrary(scope.client, user.id),
    }
  } catch (error) {
    if (!(error instanceof Response)) throw error
    return data(
      {
        kind: 'library-unavailable' as const,
        account,
        message: await error.text(),
      },
      { status: error.status },
    )
  }
}

type ActiveDialog =
  | { kind: 'save'; reference?: string }
  | { kind: 'collection' }
  | {
      kind: 'import-collection'
      trigger: HTMLButtonElement | null
      initial?: SharedCollection
    }
  | { kind: 'commands'; trigger: HTMLButtonElement }
  | {
      kind: 'collection-commands'
      collection: Collection
      skills: Skill[]
      trigger: HTMLButtonElement
    }
  | { kind: 'organize'; skill: Skill; trigger: HTMLButtonElement | null }
  | {
      kind: 'add-to-collections'
      skills: Skill[]
      trigger: HTMLButtonElement
    }
  | { kind: 'remove-selection'; skills: Skill[]; trigger: HTMLButtonElement }

export default function Home({ loaderData }: Route.ComponentProps) {
  switch (loaderData.kind) {
    case 'signed-out':
      return <Welcome notice={loaderData.notice} />
    case 'session-unverified':
      return (
        <Recovery
          title="Your session could not be verified"
          message={loaderData.message}
          account={null}
        />
      )
    case 'library-unavailable':
      return (
        <Recovery
          title="Your library could not be opened"
          message={loaderData.message}
          account={loaderData.account}
        />
      )
    case 'ready':
      return (
        <AccountGuard
          key={loaderData.account.id}
          account={loaderData.account}
          initial={loaderData.library}
        />
      )
  }
}

function Recovery({
  title,
  message,
  account,
}: {
  title: string
  message: string
  account: Account | null
}) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-3 p-6">
      <h1 className="text-balance font-[520] text-[1.75rem] leading-tight tracking-[-0.02em]">
        {title}
      </h1>
      <p className="text-muted-foreground">{message}</p>
      {account ? (
        <p className="text-muted-foreground">
          Signed in as {account.name}. Your saved data has not been reset.
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <a href="/" className={buttonClassName({ variant: 'primary' })}>
          Try again
        </a>
        <form method="post" action="/auth/logout">
          {account && <input type="hidden" name="account" value={account.id} />}
          <Button type="submit" variant="ghost">
            {account ? 'Sign out' : 'Sign out on this device'}
          </Button>
        </form>
      </div>
    </main>
  )
}

function AccountGuard({
  account,
  initial,
}: {
  account: { id: string; name: string }
  initial: LibraryDocument
}) {
  const [lost, setLost] = useState(false)
  useEffect(() => {
    const lose = () => setLost(true)
    const check = () => {
      void verifyAccount(account.id).catch(() => {})
    }
    window.addEventListener('skill-layer-auth-lost', lose)
    window.addEventListener('focus', check)
    return () => {
      window.removeEventListener('skill-layer-auth-lost', lose)
      window.removeEventListener('focus', check)
    }
  }, [account.id])
  if (lost)
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-3 p-6">
        <h1 className="text-balance font-[520] text-[1.75rem] leading-tight tracking-[-0.02em]">
          Your session changed
        </h1>
        <p className="text-muted-foreground">
          Another account signed in or out in this browser. Reload to open the
          current account.
        </p>
        <a
          href="/"
          className={cn(
            buttonClassName({ variant: 'primary' }),
            'mt-3 self-start',
          )}
        >
          Reload
        </a>
      </main>
    )
  return <LibraryEditor account={account} initial={initial} />
}

function LibraryEditor({
  account,
  initial,
}: {
  account: { id: string; name: string }
  initial: LibraryDocument
}) {
  const { library, status, update, addSharedCollection } = useLibrary(
    initial,
    account.id,
  )
  const { skills, collections } = library
  const [selected, setSelected] = useState<string[]>([])
  const [view, setView] = useState<View>({ kind: 'all' })
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState<ActiveDialog | null>(null)
  const [arrived, setArrived] = useState<string[]>([])
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const openLinkedCollection = () => {
      const data =
        linkedCollectionData(window.location.hash) ??
        sessionStorage.getItem(pendingCollectionKey)
      if (!data) return
      sessionStorage.removeItem(pendingCollectionKey)
      if (window.location.hash)
        history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}`,
        )
      readCollectionLink(data).then(
        (initial) =>
          setDialog({ kind: 'import-collection', trigger: null, initial }),
        (error: unknown) =>
          toast.error(
            error instanceof Error
              ? error.message
              : 'This collection link could not be opened.',
          ),
      )
    }
    openLinkedCollection()
    window.addEventListener('hashchange', openLinkedCollection)
    return () => window.removeEventListener('hashchange', openLinkedCollection)
  }, [])
  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (
        event.key !== '/' ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        target.closest('input, textarea, select, [contenteditable="true"]') ||
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="menu"]',
        )
      )
        return
      event.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [])
  const needle = query.trim().toLowerCase()
  const rank = (skill: Skill) =>
    `${skill.title} ${skill.name}`.toLowerCase().includes(needle)
      ? 0
      : skill.source.toLowerCase().includes(needle)
        ? 1
        : skill.description.toLowerCase().includes(needle)
          ? 2
          : 3
  const inView = skills.filter((skill) => {
    if (view.kind === 'unsorted' && skill.collections.length) return false
    if (view.kind === 'collection' && !skill.collections.includes(view.id))
      return false
    return true
  })
  const visible = needle
    ? inView
        .filter((skill) => rank(skill) < 3)
        .sort((a, b) => rank(a) - rank(b))
    : inView
  const selectedSkills = skills.filter((skill) => selected.includes(skill.id))
  const outside =
    selectedSkills.length -
    visible.filter((skill) => selected.includes(skill.id)).length

  async function save(
    change: (value: LibraryDocument) => LibraryDocument,
    message?: string,
  ) {
    const alreadyUnconfirmed = status === 'unconfirmed'
    try {
      await update(change)
      if (message) toast.success(message)
      return true
    } catch (error) {
      if (
        alreadyUnconfirmed ||
        !(error instanceof Error && error.message === UNCONFIRMED_SAVE_MESSAGE)
      )
        toast.error(
          error instanceof Error
            ? error.message
            : 'Your change could not be saved.',
        )
      return false
    }
  }
  function changeView(next: View) {
    setView(next)
    setQuery('')
  }
  async function createCollection({
    name,
    skillIds = [],
  }: {
    name: string
    skillIds?: string[]
  }) {
    const collection = { id: crypto.randomUUID(), name }
    const saved = await save(
      (current) => ({
        ...current,
        collections: [...current.collections, collection],
        skills: current.skills.map((skill) =>
          skillIds.includes(skill.id)
            ? { ...skill, collections: [...skill.collections, collection.id] }
            : skill,
        ),
      }),
      skillIds.length
        ? `Created ${name} and added ${skillIds.length} ${skillIds.length === 1 ? 'skill' : 'skills'}.`
        : `Created ${name}.`,
    )
    return saved ? collection : null
  }
  function selectSkills(ids: string[], checked: boolean) {
    setSelected((current) =>
      checked
        ? [...new Set([...current, ...ids])]
        : current.filter((value) => !ids.includes(value)),
    )
  }
  function addVisible() {
    const added = visible.filter((skill) => !selected.includes(skill.id)).length
    setSelected((current) => [
      ...new Set([...current, ...visible.map((skill) => skill.id)]),
    ])
    toast.success(
      added
        ? `Selected ${added}${selected.length ? ' more' : ''} ${added === 1 ? 'skill' : 'skills'}.`
        : 'All shown skills are already selected.',
    )
  }
  async function removeMembership(skill: Skill, collectionId: string) {
    const collection = collections.find((item) => item.id === collectionId)
    if (!collection) return
    const saved = await save((current) => ({
      ...current,
      skills: current.skills.map((item) =>
        item.id === skill.id
          ? {
              ...item,
              collections: item.collections.filter((id) => id !== collectionId),
            }
          : item,
      ),
    }))
    if (!saved) return
    searchRef.current?.focus()
    toast.success(
      `Removed from ${collection.name}.${selected.includes(skill.id) ? ' Still selected.' : ' Still in your library.'}`,
      {
        duration: 8000,
        action: {
          label: 'Undo',
          onClick: () => {
            void save((current) => {
              if (
                !current.collections.some((item) => item.id === collectionId) ||
                !current.skills.some((item) => item.id === skill.id)
              )
                throw new Error('The skill or collection no longer exists.')
              return {
                ...current,
                skills: current.skills.map((item) =>
                  item.id === skill.id
                    ? {
                        ...item,
                        collections: [
                          ...new Set([...item.collections, collectionId]),
                        ],
                      }
                    : item,
                ),
              }
            }, `Restored to ${collection.name}.`)
          },
        },
      },
    )
  }
  return (
    <div className="flex h-dvh flex-col" aria-busy={status === 'saving'}>
      {status === 'unconfirmed' && (
        <p
          role="alert"
          className="border-border border-b bg-muted px-4 py-2 text-sm"
        >
          Your change was saved, but your session could not be confirmed.{' '}
          <a href="/" className="font-medium underline underline-offset-2">
            Reload to continue
          </a>
        </p>
      )}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <Sidebar
          account={account}
          onRestore={async (document) => {
            const saved = await save(
              (current) => ({ ...document, revision: current.revision }),
              'Library restored.',
            )
            if (!saved) return false
            setSelected([])
            setQuery('')
            if (
              view.kind === 'collection' &&
              !document.collections.some((item) => item.id === view.id)
            )
              changeView({ kind: 'all' })
            return true
          }}
          skills={skills}
          collections={collections}
          view={view}
          onView={changeView}
          onCreateCollection={() => setDialog({ kind: 'collection' })}
          onImportCollection={(trigger) =>
            setDialog({ kind: 'import-collection', trigger })
          }
          onRenameCollection={(id, name) =>
            save(
              (current) => ({
                ...current,
                collections: current.collections.map((item) =>
                  item.id === id ? { ...item, name } : item,
                ),
              }),
              `Renamed collection to ${name}.`,
            )
          }
          onDeleteCollection={async (id) => {
            const saved = await save(
              (current) => ({
                ...current,
                collections: current.collections.filter(
                  (item) => item.id !== id,
                ),
                skills: current.skills.map((skill) => ({
                  ...skill,
                  collections: skill.collections.filter(
                    (value) => value !== id,
                  ),
                })),
              }),
              'Collection deleted. Its skills are still in your library.',
            )
            if (saved && view.kind === 'collection' && view.id === id)
              changeView({ kind: 'all' })
            return saved
          }}
        />
        <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
          <div className="scroll-area flex min-h-0 flex-1 flex-col">
            {view.kind === 'audit' ? (
              <AuditIntro />
            ) : (
              <Library
                searchRef={searchRef}
                skills={skills}
                visible={visible}
                collections={collections}
                selected={selected}
                arrived={arrived}
                view={view}
                query={query}
                onQuery={setQuery}
                onSelect={selectSkills}
                onAddVisible={addVisible}
                onSave={(reference) => setDialog({ kind: 'save', reference })}
                onCollectionCommands={(collection, trigger) =>
                  setDialog({
                    kind: 'collection-commands',
                    collection,
                    skills: skills.filter((skill) =>
                      skill.collections.includes(collection.id),
                    ),
                    trigger,
                  })
                }
                onOrganize={(skill, trigger) =>
                  setDialog({ kind: 'organize', skill, trigger })
                }
                onRemoveMembership={removeMembership}
                onRemoveSkill={async (id) => {
                  const saved = await save(
                    (current) => ({
                      ...current,
                      skills: current.skills.filter((skill) => skill.id !== id),
                    }),
                    'Skill removed from your library.',
                  )
                  if (saved) selectSkills([id], false)
                  return saved
                }}
                onBrowse={() => changeView({ kind: 'all' })}
              />
            )}
          </div>
          {view.kind !== 'audit' && selectedSkills.length > 0 && (
            <SelectionBar
              selected={selectedSkills.length}
              outside={outside}
              onClear={() => {
                searchRef.current?.focus()
                setSelected([])
              }}
              onReview={(trigger) => setDialog({ kind: 'commands', trigger })}
              onAddToCollections={(trigger) =>
                setDialog({
                  kind: 'add-to-collections',
                  skills: selectedSkills,
                  trigger,
                })
              }
              onRemove={(trigger) =>
                setDialog({
                  kind: 'remove-selection',
                  skills: selectedSkills,
                  trigger,
                })
              }
            />
          )}
        </main>
      </div>
      {dialog?.kind === 'import-collection' && (
        <ImportCollectionDialog
          library={library}
          initial={dialog.initial}
          finalFocus={() =>
            dialog.trigger?.isConnected ? dialog.trigger : searchRef.current
          }
          onClose={() => setDialog(null)}
          onImport={async (shared) => {
            const collection = await addSharedCollection(shared)
            toast.success(`Imported ${collection.name} into your library.`)
            return collection
          }}
          onOpen={(collection) => {
            setDialog(null)
            changeView({ kind: 'collection', id: collection.id })
            requestAnimationFrame(() => searchRef.current?.focus())
          }}
        />
      )}
      {dialog?.kind === 'save' && (
        <SaveDialog
          accountId={account.id}
          skills={skills}
          collections={collections}
          initialCollection={view.kind === 'collection' ? view.id : undefined}
          initialReference={dialog.reference}
          onClose={() => setDialog(null)}
          onSave={async (additions) => {
            const saved = await save(
              (current) => ({
                ...current,
                skills: [...additions, ...current.skills],
              }),
              `${additions.length} ${additions.length === 1 ? 'skill' : 'skills'} saved to your library.`,
            )
            if (saved) {
              setDialog(null)
              setArrived(additions.map((skill) => skill.id))
              setTimeout(() => setArrived([]), 2000)
              requestAnimationFrame(() => searchRef.current?.focus())
            }
            return saved
          }}
        />
      )}
      {dialog?.kind === 'collection' && (
        <CollectionNameDialog
          collections={collections}
          onClose={() => setDialog(null)}
          onSave={async (name) => {
            const collection = await createCollection({ name })
            if (collection) {
              setDialog(null)
              changeView({ kind: 'collection', id: collection.id })
            }
            return collection !== null
          }}
        />
      )}
      {dialog?.kind === 'organize' && (
        <OrganizeDialog
          target={{ kind: 'skill', skill: dialog.skill }}
          onCreate={async (name) => {
            const collection = await createCollection({
              name,
              skillIds: [dialog.skill.id],
            })
            if (collection) {
              setDialog(null)
              requestAnimationFrame(() => {
                if (!dialog.trigger?.isConnected) searchRef.current?.focus()
              })
            }
            return collection !== null
          }}
          collections={collections}
          finalFocus={dialog.trigger}
          fallbackFocusRef={searchRef}
          onClose={() => setDialog(null)}
          onSave={async (ids) => {
            const saved = await save(
              (current) => ({
                ...current,
                skills: current.skills.map((skill) =>
                  skill.id === dialog.skill.id
                    ? { ...skill, collections: ids }
                    : skill,
                ),
              }),
              'Collections updated.',
            )
            if (saved) {
              setDialog(null)
              requestAnimationFrame(() => {
                if (!dialog.trigger?.isConnected) searchRef.current?.focus()
              })
            }
            return saved
          }}
        />
      )}
      {dialog?.kind === 'add-to-collections' && (
        <OrganizeDialog
          target={{ kind: 'selection', skills: dialog.skills, outside }}
          onCreate={async (name) => {
            const collection = await createCollection({
              name,
              skillIds: dialog.skills.map((skill) => skill.id),
            })
            if (collection) setDialog(null)
            return collection !== null
          }}
          collections={collections}
          finalFocus={dialog.trigger}
          fallbackFocusRef={searchRef}
          onClose={() => setDialog(null)}
          onSave={async (ids) => {
            const saved = await save(
              (current) => ({
                ...current,
                skills: current.skills.map((skill) =>
                  dialog.skills.some((selected) => selected.id === skill.id)
                    ? {
                        ...skill,
                        collections: [
                          ...new Set([...skill.collections, ...ids]),
                        ],
                      }
                    : skill,
                ),
              }),
              `Collections updated for ${dialog.skills.length} selected ${dialog.skills.length === 1 ? 'skill' : 'skills'}.`,
            )
            if (saved) setDialog(null)
            return saved
          }}
        />
      )}
      {dialog?.kind === 'remove-selection' && (
        <ConfirmDialog
          title={
            dialog.skills.length === 1
              ? `Remove “${dialog.skills[0].title}”?`
              : `Remove ${dialog.skills.length} skills?`
          }
          description={`${outside ? `Includes ${outside} selected ${outside === 1 ? 'skill' : 'skills'} outside this view. ` : ''}Removes ${dialog.skills.length === 1 ? 'this reference' : 'these references'} from your library, all collections, and your current selection. Installed skills are unaffected.`}
          confirmLabel="Remove from library"
          pendingLabel="Removing…"
          triggerRef={{ current: dialog.trigger }}
          removedFocusRef={searchRef}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const ids = dialog.skills.map((skill) => skill.id)
            const saved = await save(
              (current) => ({
                ...current,
                skills: current.skills.filter(
                  (skill) => !ids.includes(skill.id),
                ),
              }),
              ids.length === 1
                ? 'Skill removed from your library.'
                : `${ids.length} skills removed from your library.`,
            )
            if (saved) {
              selectSkills(ids, false)
              setDialog(null)
              requestAnimationFrame(() => searchRef.current?.focus())
            }
            return saved
          }}
        />
      )}
      {dialog?.kind === 'commands' && (
        <CommandsDialog
          skills={selectedSkills}
          scope={{ kind: 'selection', outside }}
          finalFocus={() =>
            dialog.trigger.isConnected ? dialog.trigger : searchRef.current
          }
          onRemove={(id) => selectSkills([id], false)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'collection-commands' && (
        <CommandsDialog
          skills={dialog.skills}
          scope={{ kind: 'collection', name: dialog.collection.name }}
          finalFocus={() =>
            dialog.trigger.isConnected ? dialog.trigger : searchRef.current
          }
          onRemove={(id) =>
            setDialog((current) =>
              current?.kind === 'collection-commands'
                ? {
                    ...current,
                    skills: current.skills.filter((skill) => skill.id !== id),
                  }
                : current,
            )
          }
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  )
}
