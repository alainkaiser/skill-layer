import { useRef, useState } from 'react'
import { toast } from 'sonner'
import type { Collection, LibraryDocument, Skill, View } from '~/data/library'
import { loadLibrary } from '~/lib/api'
import { useLibrary } from '~/lib/use-library'
import type { Route } from './+types/home'
import { LocalAudit } from './home/audit'
import { OrganizeDialog } from './home/collection-dialog'
import { CollectionNameDialog } from './home/collection-name-dialog'
import { CommandsDialog } from './home/commands-dialog'
import { ImportCollectionDialog } from './home/import-collection-dialog'
import { Library } from './home/library'
import { SaveDialog } from './home/save-dialog'
import { SelectionBar } from './home/selection-bar'
import { Sidebar } from './home/sidebar'

export function meta(_: Route.MetaArgs) {
  return [
    { title: 'Skill Layer — your skill library' },
    {
      name: 'description',
      content: 'A personal library of skill references and collections.',
    },
  ]
}

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  return loadLibrary(request.signal)
}

type ActiveDialog =
  | { kind: 'save' | 'collection' }
  | { kind: 'import-collection'; trigger: HTMLButtonElement }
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

export default function Home({ loaderData }: Route.ComponentProps) {
  const { library, saving, update, addSharedCollection } =
    useLibrary(loaderData)
  const { skills, collections } = library
  const [selected, setSelected] = useState<string[]>([])
  const [view, setView] = useState<View>({ kind: 'all' })
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState<ActiveDialog | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const visible = skills.filter((skill) => {
    if (view.kind === 'unsorted' && skill.collections.length) return false
    if (view.kind === 'collection' && !skill.collections.includes(view.id))
      return false
    return `${skill.title} ${skill.name} ${skill.description} ${skill.source}`
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  })
  const selectedSkills = skills.filter((skill) => selected.includes(skill.id))
  const outside =
    selectedSkills.length -
    visible.filter((skill) => selected.includes(skill.id)).length

  async function save(
    change: (value: LibraryDocument) => LibraryDocument,
    message?: string,
  ) {
    try {
      await update(change)
      if (message) toast.success(message)
      return true
    } catch (error) {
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
        ? `Created ${name} and added ${skillIds.length} ${skillIds.length === 1 ? 'skill' : 'skills'}`
        : `Created ${name}`,
    )
    return saved ? collection : null
  }
  function selectSkill(id: string, checked: boolean) {
    setSelected((current) =>
      checked
        ? [...new Set([...current, id])]
        : current.filter((value) => value !== id),
    )
  }
  function addVisible() {
    const added = visible.filter((skill) => !selected.includes(skill.id)).length
    setSelected((current) => [
      ...new Set([...current, ...visible.map((skill) => skill.id)]),
    ])
    toast.success(
      `Added ${added} ${added === 1 ? 'skill' : 'skills'}${visible.length > added ? ` · ${visible.length - added} already selected` : ''}`,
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
            }, `Restored to ${collection.name}`)
          },
        },
      },
    )
  }
  return (
    <div className="flex h-dvh flex-col" aria-busy={saving}>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <Sidebar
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
              `Renamed collection to ${name}`,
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
              'Collection deleted. Your skills are still in the library.',
            )
            if (saved && view.kind === 'collection' && view.id === id)
              changeView({ kind: 'all' })
            return saved
          }}
        />
        <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {view.kind === 'audit' ? (
              <LocalAudit />
            ) : (
              <Library
                searchRef={searchRef}
                skills={skills}
                visible={visible}
                collections={collections}
                selected={selected}
                view={view}
                query={query}
                onQuery={setQuery}
                onSelect={selectSkill}
                onAddVisible={addVisible}
                onSave={() => setDialog({ kind: 'save' })}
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
                  if (saved) selectSkill(id, false)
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
            />
          )}
        </main>
      </div>
      {dialog?.kind === 'import-collection' && (
        <ImportCollectionDialog
          library={library}
          finalFocus={() =>
            dialog.trigger.isConnected ? dialog.trigger : searchRef.current
          }
          onClose={() => setDialog(null)}
          onImport={addSharedCollection}
          onOpen={(collection) => {
            setDialog(null)
            changeView({ kind: 'collection', id: collection.id })
            requestAnimationFrame(() => searchRef.current?.focus())
          }}
        />
      )}
      {dialog?.kind === 'save' && (
        <SaveDialog
          skills={skills}
          collections={collections}
          initialCollection={view.kind === 'collection' ? view.id : undefined}
          onClose={() => setDialog(null)}
          onSave={async (additions) => {
            const saved = await save(
              (current) => ({
                ...current,
                skills: [...additions, ...current.skills],
              }),
              `${additions.length} ${additions.length === 1 ? 'skill' : 'skills'} saved to your library`,
            )
            if (saved) {
              setDialog(null)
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
              'Collections updated',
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
          target={{ kind: 'selection', skills: dialog.skills }}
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
              `Collections updated for ${dialog.skills.length} selected ${dialog.skills.length === 1 ? 'skill' : 'skills'}`,
            )
            if (saved) setDialog(null)
            return saved
          }}
        />
      )}
      {dialog?.kind === 'commands' && (
        <CommandsDialog
          skills={selectedSkills}
          scope={{ kind: 'selection' }}
          finalFocus={() =>
            dialog.trigger.isConnected ? dialog.trigger : searchRef.current
          }
          onRemove={(id) => selectSkill(id, false)}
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
