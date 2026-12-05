import {
  ArrowLeft,
  BookmarkPlus,
  FolderPlus,
  Inbox,
  Plus,
  Search,
  X,
} from 'lucide-react'
import { type RefObject, useRef } from 'react'
import { Button } from '~/components/ui/button'
import { Checkbox } from '~/components/ui/checkbox'
import { Input } from '~/components/ui/field'
import { Path } from '~/components/ui/path'
import type { Collection, Skill, View } from '~/data/library'
import { cn } from '~/lib/cn'
import { sourceUrl } from '~/lib/commands'
import { SkillActions } from './skill-actions'
import { SkillDescription } from './skill-description'

type Props = {
  searchRef: RefObject<HTMLInputElement | null>
  skills: Skill[]
  visible: Skill[]
  collections: Collection[]
  selected: string[]
  arrived: string[]
  view: View
  query: string
  onQuery: (value: string) => void
  onSelect: (ids: string[], checked: boolean) => void
  onAddVisible: () => void
  onSave: (reference?: string) => void
  onCollectionCommands: (
    collection: Collection,
    trigger: HTMLButtonElement,
  ) => void
  onOrganize: (skill: Skill, trigger: HTMLButtonElement | null) => void
  onRemoveMembership: (skill: Skill, collectionId: string) => Promise<void>
  onRemoveSkill: (id: string) => Promise<boolean>
  onBrowse: () => void
}

export function Library({
  searchRef,
  skills,
  visible,
  collections,
  selected,
  arrived,
  view,
  query,
  onQuery,
  onSelect,
  onAddVisible,
  onSave,
  onCollectionCommands,
  onOrganize,
  onRemoveMembership,
  onRemoveSkill,
  onBrowse,
}: Props) {
  const collection =
    view.kind === 'collection'
      ? collections.find((item) => item.id === view.id)
      : undefined
  const title =
    collection?.name ??
    (view.kind === 'unsorted' ? 'Unsorted skills' : 'All skills')
  const description = collection
    ? 'A collection of skills to use together.'
    : view.kind === 'unsorted'
      ? 'Saved skills without a collection.'
      : 'Keep the skills you want to reach for again.'
  const firstRun = skills.length === 0
  const anchorRef = useRef<string | null>(null)
  function toggle(index: number, checked: boolean, range: boolean) {
    const anchor = visible.findIndex((skill) => skill.id === anchorRef.current)
    const from = range && anchor >= 0 ? anchor : index
    const [start, end] = from < index ? [from, index] : [index, from]
    onSelect(
      visible.slice(start, end + 1).map((skill) => skill.id),
      checked,
    )
    anchorRef.current = visible[index].id
  }
  const clearSearch = () => {
    searchRef.current?.focus()
    onQuery('')
  }
  return (
    <div className="library-container flex flex-1 flex-col pt-6 sm:pt-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="break-words font-[520] text-[1.75rem] leading-tight tracking-[-0.02em]">
            {title}
          </h1>
          <p className="field-copy mt-1 text-muted-foreground">{description}</p>
        </div>
        {!firstRun && (
          <div
            className={cn(
              'flex items-center gap-2',
              collection && 'w-full flex-wrap sm:w-auto',
            )}
          >
            {collection && (
              <Button
                variant={selected.length ? 'secondary' : 'primary'}
                className="flex-1 sm:flex-none"
                disabled={
                  !skills.some((skill) =>
                    skill.collections.includes(collection.id),
                  )
                }
                aria-label={`Get collection commands for ${collection.name}`}
                onClick={(event) =>
                  onCollectionCommands(collection, event.currentTarget)
                }
              >
                Get collection commands
              </Button>
            )}
            <Button
              variant={collection || selected.length ? 'secondary' : 'primary'}
              className={collection ? 'flex-1 sm:flex-none' : undefined}
              onClick={() => onSave()}
            >
              <Plus aria-hidden="true" />
              <span className="hidden sm:inline">Save skill</span>
              <span className="sm:hidden">Save</span>
            </Button>
          </div>
        )}
      </header>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-border border-b pb-3">
        <div className="relative w-full sm:max-w-80">
          <Search
            className="pointer-events-none absolute top-3 left-3 z-10 size-3.5 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            ref={searchRef}
            type="search"
            name="search"
            aria-label="Search skills"
            placeholder="Search skills or sources…"
            value={query}
            onValueChange={onQuery}
            className="bg-canvas/50 pr-8 pl-9"
          />
          {query && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Clear search"
              className="absolute top-[3px] right-1 size-8"
              onClick={clearSearch}
            >
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className="flex min-h-8 items-center gap-3">
          <span className="text-muted-foreground text-xs tabular-nums">
            {visible.length} {visible.length === 1 ? 'skill' : 'skills'}
          </span>
          {visible.length > 0 && (
            <Button variant="ghost" size="small" onClick={onAddVisible}>
              Select all shown
            </Button>
          )}
        </div>
      </div>
      {visible.length ? (
        <ul className="divide-y divide-border pb-6" aria-label="Skills">
          {visible.map((skill, index) => (
            <li
              key={skill.id}
              data-skill={skill.id}
              className={cn(
                'relative flex items-start gap-3 px-3 py-3 transition-colors duration-150 motion-reduce:transition-none',
                selected.includes(skill.id)
                  ? 'bg-accent'
                  : 'hover:bg-canvas/70',
                arrived.includes(skill.id) && 'row-arrive',
              )}
            >
              <Checkbox
                id={`select-${skill.id}`}
                className="mt-0.5"
                checked={selected.includes(skill.id)}
                onMouseDown={(event) => {
                  if (event.shiftKey) event.preventDefault()
                }}
                onClick={(event) => {
                  if (event.shiftKey) {
                    event.preventDefault()
                    toggle(index, !selected.includes(skill.id), true)
                  }
                }}
                onCheckedChange={(checked) => toggle(index, checked, false)}
              />
              <div className="min-w-0 flex-1">
                <label
                  htmlFor={`select-${skill.id}`}
                  className="field-copy block cursor-pointer break-words font-medium"
                >
                  {skill.title}
                </label>
                <SkillDescription
                  name={skill.title}
                  description={skill.description}
                  metadata={
                    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                      {sourceUrl(skill.source) ? (
                        <a
                          href={sourceUrl(skill.source) ?? undefined}
                          target="_blank"
                          rel="noreferrer"
                          className="focus-ring wrap-anywhere rounded-sm font-mono text-muted-foreground underline-offset-2 hover:text-accent-foreground hover:underline"
                          title="Open on GitHub"
                        >
                          <Path value={skill.source} />
                        </a>
                      ) : (
                        <span className="wrap-anywhere font-mono text-muted-foreground">
                          <Path value={skill.source} />
                        </span>
                      )}
                      {skill.collections
                        .filter((id) => id !== collection?.id)
                        .map((id) => (
                          <span
                            key={id}
                            className="max-w-full break-words rounded-full bg-muted px-2 py-0.5 text-muted-foreground"
                          >
                            {collections.find((item) => item.id === id)?.name}
                          </span>
                        ))}
                    </div>
                  }
                />
              </div>
              <SkillActions
                skill={skill}
                collection={collection}
                fallbackFocusRef={searchRef}
                onOrganize={onOrganize}
                onRemoveMembership={onRemoveMembership}
                onRemoveSkill={onRemoveSkill}
              />
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-1 flex-col items-center px-1 pt-16 pb-14 text-center sm:pt-24">
          <div className="mb-4 text-primary">
            {firstRun ? (
              <BookmarkPlus className="size-6" aria-hidden="true" />
            ) : query ? (
              <Search className="size-6" aria-hidden="true" />
            ) : view.kind === 'unsorted' ? (
              <Inbox className="size-6" aria-hidden="true" />
            ) : (
              <FolderPlus className="size-6" aria-hidden="true" />
            )}
          </div>
          <h2 className="font-semibold text-xl tracking-tight">
            {firstRun
              ? 'Start your skill library'
              : query
                ? 'No matching skills'
                : view.kind === 'unsorted'
                  ? 'Nothing unsorted'
                  : 'Room for something useful'}
          </h2>
          <p className="field-copy mt-2 max-w-80 text-muted-foreground">
            {firstRun
              ? 'Save a skill link or install command. Organize it into collections when you’re ready.'
              : query
                ? 'Try another name or source, or clear your search.'
                : view.kind === 'unsorted'
                  ? 'Every saved skill is in a collection.'
                  : 'Save a skill here, or organize one from your library.'}
          </p>
          <Button
            className="mt-5"
            variant={firstRun ? 'primary' : 'secondary'}
            onClick={firstRun ? () => onSave() : query ? clearSearch : onBrowse}
          >
            {firstRun ? (
              <Plus aria-hidden="true" />
            ) : query ? (
              <X aria-hidden="true" />
            ) : (
              <ArrowLeft aria-hidden="true" />
            )}
            {firstRun
              ? 'Save your first skill'
              : query
                ? 'Clear search'
                : 'Browse all skills'}
          </Button>
          {firstRun && (
            <p className="field-copy mt-6 text-muted-foreground">
              Not sure where to start?{' '}
              <button
                type="button"
                className="focus-ring rounded-sm font-medium text-primary underline-offset-2 hover:underline"
                onClick={() => onSave('anthropics/skills')}
              >
                Browse anthropics/skills
              </button>
              . Saving a reference doesn’t install anything.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
