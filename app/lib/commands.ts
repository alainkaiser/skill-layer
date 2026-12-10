import type { Skill } from '../../shared/library.js'

/**
 * Writes an argument that sh, bash, zsh, PowerShell and cmd.exe all read back
 * unchanged, or returns null. The allowed characters contain no command
 * separator, expansion, escape or quote in any of these shells, so even a
 * shell that reads the double quotes differently, such as cmd.exe running
 * npx.cmd for PowerShell, cannot run part of the value as a command.
 * `%` is allowed only in the `%XX` escapes of encoded Git refs.
 */
export function shellArgument(value: string): string | null {
  if (value.startsWith('-')) return null
  if (/^[A-Za-z][\w./:@-]*$/.test(value)) return value
  if (/^(?:[\p{L}\p{M}\p{N} _.,/:@+=#~'‘’-]|%[0-9A-F]{2})+$/u.test(value))
    return `"${value}"`
  return null
}

export function skillsWithoutCommands(skills: Skill[]) {
  return skills.filter(
    (skill) =>
      shellArgument(skill.source) === null ||
      shellArgument(skill.name) === null,
  )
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
  if (
    skillNameCollisions(skills).length ||
    skillsWithoutCommands(skills).length
  )
    return []
  const sources = new Map<string, Set<string>>()
  for (const skill of skills) {
    const names = sources.get(skill.source) ?? new Set<string>()
    names.add(skill.name)
    sources.set(skill.source, names)
  }
  return [...sources].map(
    ([source, names]) =>
      `npx skills add ${shellArgument(source)} --skill ${[...names].map(shellArgument).join(' ')}`,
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
