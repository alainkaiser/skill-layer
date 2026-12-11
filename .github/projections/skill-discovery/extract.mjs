import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { request, result } from '@githubnext/projections-sdk/extractor'

const schema = 'architecture/v0'
const subject = 'shared/harnesses.ts'
const evidence = [{ kind: 'file', source: subject }]

const scopes = {
  user: {
    label: 'User folders',
    folder: (location) => `~/.${location}/skills`,
  },
  project: {
    label: 'Project folder',
    folder: (location) => `<project>/.${location}/skills`,
  },
  parent: {
    label: 'Parent folders',
    folder: (location) => `<parent>/.${location}/skills`,
  },
  nested: {
    label: 'Nested folders',
    folder: (location) => `<area>/.${location}/skills`,
  },
  system: {
    label: 'Managed folders',
    folder: (location) =>
      location === 'codex'
        ? '/etc/codex/skills'
        : `<managed>/.${location}/skills`,
  },
}
const reading = new Set(['expected', 'conditional'])
// 80d17ff renamed the harness: "Grok Build (formerly Cursor)", per the README.
const formerly = { 'grok-build': 'cursor' }
const previously = (harness, id) =>
  formerly[harness] ? { previousIds: [id(formerly[harness])] } : {}

function fail(message) {
  process.stderr.write(`skill-discovery: ${message}\n`)
  process.exit(1)
}

if (!request.subjectExists(subject)) {
  result({ schema })
} else {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        return nextResolve(specifier, context)
      } catch (error) {
        if (
          error?.code !== 'ERR_MODULE_NOT_FOUND' ||
          !specifier.startsWith('.') ||
          !specifier.endsWith('.js')
        )
          throw error
        return nextResolve(`${specifier.slice(0, -3)}.ts`, context)
      }
    },
  })
  const load = (path) => import(pathToFileURL(join(request.root, path)).href)
  const { rootRules, harnessNames } = await load(subject)
  const { harnesses, rootScopes, rootLocations } = await load('shared/audit.ts')

  if (typeof rootRules !== 'function')
    fail(`${subject} no longer exports rootRules`)
  if (typeof harnessNames !== 'object' || harnessNames === null)
    fail(`${subject} no longer exports harnessNames`)
  for (const [name, value] of Object.entries({
    harnesses,
    rootScopes,
    rootLocations,
  }))
    if (!Array.isArray(value))
      fail(`shared/audit.ts no longer exports ${name} as an array`)

  const entities = {}
  const relationships = {}
  for (const harness of harnesses) {
    if (typeof harnessNames[harness] !== 'string')
      fail(`harnessNames has no name for ${harness}`)
    entities[`tool:${harness}`] = {
      kind: 'tool',
      label: harnessNames[harness],
      evidence,
      ...previously(harness, (old) => `tool:${old}`),
    }
  }
  for (const scope of rootScopes) {
    if (!(scope in scopes))
      fail(`the scope ${scope} has no label here; add it to scopes`)
    for (const location of rootLocations) {
      const rules = rootRules({ scope, location })
      const folder = `${scope}:${location}`
      let read = false
      for (const harness of harnesses) {
        const rule = rules[harness]
        if (!rule || !reading.has(rule[0])) continue
        const [state, note] = rule
        read = true
        relationships[`reads:${harness}->${folder}`] = {
          kind: 'reads',
          from: `tool:${harness}`,
          to: `folder:${folder}`,
          data: { state, note },
          evidence,
          ...previously(harness, (old) => `reads:${old}->${folder}`),
        }
      }
      if (!read) continue
      entities[`scope:${scope}`] = {
        kind: 'module',
        label: scopes[scope].label,
        evidence,
      }
      entities[`folder:${folder}`] = {
        kind: 'skill-folder',
        label: scopes[scope].folder(location),
        evidence,
      }
      relationships[`contains:${scope}->${folder}`] = {
        kind: 'contains',
        from: `scope:${scope}`,
        to: `folder:${folder}`,
        evidence,
      }
    }
  }
  if (!Object.values(relationships).some((item) => item.kind === 'reads'))
    fail(`rootRules in ${subject} gave no folder any tool reads`)

  result({ schema, entities, relationships })
}
