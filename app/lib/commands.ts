import type { Skill } from '../../shared/library.js'

export function shellArgument(value: string) {
  return /^[a-zA-Z0-9_./:@-]+$/.test(value) && !value.startsWith('-')
    ? value
    : `'${value.replaceAll("'", "'\\''")}'`
}

export function installedSkillName(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9._]+/g, '-')
      .replace(/^[.-]+|[.-]+$/g, '')
      .substring(0, 255) || 'unnamed-skill'
  )
}

export function skillNameCollisions(skills: Skill[]) {
  const groups = new Map<string, Skill[]>()
  for (const skill of skills) {
    const name = installedSkillName(skill.name)
    const group = groups.get(name) ?? []
    if (
      !group.some(
        (item) => item.source === skill.source && item.name === skill.name,
      )
    )
      group.push(skill)
    groups.set(name, group)
  }
  return [...groups.entries()].filter(([, group]) => group.length > 1)
}

export function skillCommands(skills: Skill[]) {
  if (skillNameCollisions(skills).length) return []
  const sources = new Map<string, Set<string>>()
  for (const skill of skills) {
    const names = sources.get(skill.source) ?? new Set<string>()
    names.add(skill.name)
    sources.set(skill.source, names)
  }
  return [...sources].map(
    ([source, names]) =>
      `npx skills add ${shellArgument(source)} \\\n  --skill ${[...names].map(shellArgument).join(' ')}`,
  )
}

export function sourceUrl(source: string): string | null {
  const match = /^([\w.-]+)\/([\w.-]+)((?:\/[^#\s]+)?)(?:#(.+))?$/.exec(source)
  if (!match) return null
  const [, owner, repo, path, ref] = match
  const base = `https://github.com/${owner}/${repo}`
  if (!path && !ref) return base
  return `${base}/tree/${ref ?? 'HEAD'}${path}`
}
