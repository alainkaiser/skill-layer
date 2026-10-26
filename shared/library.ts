export type SkillReference = {
  name: string
  title: string
  description: string
  source: string
}

export type Skill = SkillReference & {
  id: string
  collections: string[]
}

export type Collection = { id: string; name: string }

export type LibraryDocument = {
  version: 1
  revision: number
  skills: Skill[]
  collections: Collection[]
}

export type ResolvedSource = { skills: SkillReference[] }
