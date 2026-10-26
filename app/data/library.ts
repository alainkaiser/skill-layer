export type {
  Collection,
  LibraryDocument,
  ResolvedSource,
  Skill,
  SkillReference,
} from '../../shared/library'

export type View =
  | { kind: 'all' | 'unsorted' | 'audit' }
  | { kind: 'collection'; id: string }
