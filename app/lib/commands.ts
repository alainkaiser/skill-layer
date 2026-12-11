import type { Skill } from '../../shared/library.js'

const argumentCharacters =
  /^(?:(?![\u01C0\u01C3\u02B0-\u02FF]|\u0300|\u0302|\u030E)[\p{L}\p{M}\p{N} _.,/:@+=#~'‘’-])+$/u

/**
 * Writes a double-quoted argument that sh, bash, zsh, PowerShell and cmd.exe
 * all read back unchanged, or returns null. The allowed characters contain no
 * command separator, expansion, escape or quote in any of these shells, so
 * even a shell that reads the quotes differently, such as cmd.exe running
 * npx.cmd for PowerShell, cannot run part of the value as a command. Windows
 * programs that use a legacy code page map some lookalike characters to ASCII
 * punctuation, so the NFKC form, which folds most of them, must pass too. A
 * leading `-` would read as an option and a leading `/` as a path in Git Bash.
 * Spacing modifier letters such as `ʺ`, and the letters and marks `ǀ`, `ǃ`,
 * U+0300, U+0302 and U+030E, are refused because those code pages map them to
 * quotes, `|`, `!`, `` ` `` and `^`.
 */
export function shellArgument(value: string): string | null {
  if (
    /^[-/]/.test(value) ||
    /\p{Default_Ignorable_Code_Point}/u.test(value) ||
    !argumentCharacters.test(value) ||
    !argumentCharacters.test(value.normalize('NFKC'))
  )
    return null
  return `"${value}"`
}

/**
 * The skills CLI percent-decodes the ref after `#`, so the command carries it
 * decoded: cmd.exe would expand `%XX%` pairs as variables. A ref that still
 * needs `%`, because it contains `@` or `%`, gets no command.
 */
function sourceArgument(source: string) {
  const hash = source.indexOf('#')
  if (hash < 0) return shellArgument(source)
  let ref: string
  try {
    ref = decodeURIComponent(source.slice(hash + 1))
  } catch {
    return null
  }
  return shellArgument(
    `${source.slice(0, hash)}#${ref.replace(/[%@]/g, encodeURIComponent)}`,
  )
}

export function skillsWithoutCommands(skills: Skill[]) {
  return skills.filter(
    (skill) =>
      sourceArgument(skill.source) === null ||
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
      `npx skills add ${sourceArgument(source)} --skill ${[...names].map(shellArgument).join(' ')}`,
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
