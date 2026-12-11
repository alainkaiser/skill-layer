// Hosted library access: which roles reach the hosted library database, through which grants,
// row-level-security policies and security-definer functions, once every migration has run in
// filename order. Each statement form has one handler; a form without one fails the extraction.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { request, result } from '@githubnext/projections-sdk/extractor'

const MIGRATIONS = 'supabase/migrations/*.sql'
const SCHEMA = 'architecture/v0'

const PRIVILEGES = {
  schema: ['create', 'usage'],
  table: [
    'delete',
    'insert',
    'maintain',
    'references',
    'select',
    'trigger',
    'truncate',
    'update',
  ],
  function: ['execute'],
}

const TYPE_ALIASES = {
  bool: 'boolean',
  char: 'character',
  decimal: 'numeric',
  float4: 'real',
  float8: 'double precision',
  int: 'integer',
  int2: 'smallint',
  int4: 'integer',
  int8: 'bigint',
  timestamptz: 'timestamp with time zone',
  timetz: 'time with time zone',
  varchar: 'character varying',
}

const IDENTIFIER_CHARACTER = /[A-Za-z0-9_$]/
const WORD = /[A-Za-z_][A-Za-z0-9_$]*/y
const DOLLAR_TAG = /\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/y

const squash = (text) => text.replace(/\s+/g, ' ').trim()
const snippet = (text) => {
  const line = squash(text)
  return line.length > 160 ? `${line.slice(0, 160)}…` : line
}

function stringEnd(text, start) {
  const escapes =
    /[eE]/.test(text[start - 1] ?? '') &&
    !IDENTIFIER_CHARACTER.test(text[start - 2] ?? '')
  let index = start + 1
  while (index < text.length) {
    if (escapes && text[index] === '\\') index += 2
    else if (text[index] === "'" && text[index + 1] === "'") index += 2
    else if (text[index] === "'") return index + 1
    else index++
  }
  throw new Error(`unterminated string: ${snippet(text.slice(start))}`)
}

function quotedIdentifierEnd(text, start) {
  let index = start + 1
  while (index < text.length) {
    if (text[index] === '"' && text[index + 1] === '"') index += 2
    else if (text[index] === '"') return index + 1
    else index++
  }
  throw new Error(`unterminated identifier: ${snippet(text.slice(start))}`)
}

function dollarTagAt(text, index) {
  if (IDENTIFIER_CHARACTER.test(text[index - 1] ?? '')) return null
  DOLLAR_TAG.lastIndex = index
  return DOLLAR_TAG.exec(text)?.[0] ?? null
}

function dollarEnd(text, start, tag) {
  const close = text.indexOf(tag, start + tag.length)
  if (close === -1)
    throw new Error(`unterminated ${tag} body: ${snippet(text.slice(start))}`)
  return close + tag.length
}

function blockCommentEnd(text, start) {
  let depth = 0
  let index = start
  while (index < text.length) {
    if (text.startsWith('/*', index)) {
      depth++
      index += 2
    } else if (text.startsWith('*/', index)) {
      depth--
      index += 2
      if (depth === 0) return index
    } else index++
  }
  throw new Error(`unterminated comment: ${snippet(text.slice(start))}`)
}

function quotedEnd(text, index) {
  const character = text[index]
  if (character === "'") return stringEnd(text, index)
  if (character === '"') return quotedIdentifierEnd(text, index)
  if (character === '$') {
    const tag = dollarTagAt(text, index)
    if (tag) return dollarEnd(text, index, tag)
  }
  return null
}

function lex(text) {
  const parts = []
  let code = ''
  let index = 0
  const take = (kind, end) => {
    if (code) parts.push({ kind: 'code', text: code })
    code = ''
    parts.push({ kind, text: text.slice(index, end) })
    index = end
  }
  while (index < text.length) {
    if (text.startsWith('--', index)) {
      const end = text.indexOf('\n', index)
      take('comment', end === -1 ? text.length : end)
    } else if (text.startsWith('/*', index))
      take('comment', blockCommentEnd(text, index))
    else if (text[index] === "'") take('string', stringEnd(text, index))
    else if (text[index] === '"')
      take('identifier', quotedIdentifierEnd(text, index))
    else if (text[index] === '$' && dollarTagAt(text, index))
      take('dollar', dollarEnd(text, index, dollarTagAt(text, index)))
    else code += text[index++]
  }
  if (code) parts.push({ kind: 'code', text: code })
  return parts
}

function statementsOf(text) {
  const statements = []
  let current = ''
  for (const part of lex(text)) {
    if (part.kind === 'comment') current += ' '
    else if (part.kind !== 'code') current += part.text
    else {
      const [first, ...rest] = part.text.split(';')
      current += first
      for (const piece of rest) {
        statements.push(current)
        current = piece
      }
    }
  }
  statements.push(current)
  return statements.map((statement) => statement.trim()).filter(Boolean)
}

function withoutLiterals(text) {
  return lex(text)
    .map((part) =>
      part.kind === 'comment'
        ? ' '
        : part.kind === 'string' || part.kind === 'dollar'
          ? "''"
          : part.text,
    )
    .join('')
}

function groupEnd(text, open) {
  let depth = 0
  let index = open
  while (index < text.length) {
    const end = quotedEnd(text, index)
    if (end !== null) {
      index = end
      continue
    }
    if (text[index] === '(') depth++
    else if (text[index] === ')' && --depth === 0) return index + 1
    index++
  }
  throw new Error(`unbalanced parentheses: ${snippet(text.slice(open))}`)
}

function splitTopLevel(text) {
  const pieces = []
  let start = 0
  let index = 0
  while (index < text.length) {
    const end = quotedEnd(text, index)
    if (end !== null) index = end
    else if (text[index] === '(') index = groupEnd(text, index)
    else if (text[index] === ',') {
      pieces.push(text.slice(start, index))
      start = ++index
    } else index++
  }
  pieces.push(text.slice(start))
  return pieces.map(squash).filter(Boolean)
}

function normalIdentifier(raw) {
  return raw.startsWith('"')
    ? raw.slice(1, -1).replaceAll('""', '"')
    : raw.toLowerCase()
}

class Cursor {
  constructor(text, file) {
    this.text = text
    this.file = file
    this.position = 0
  }

  fail(message) {
    throw new Error(`${this.file}: ${message}\n  in: ${snippet(this.text)}`)
  }

  skip() {
    while (/\s/.test(this.text[this.position] ?? '')) this.position++
  }

  done() {
    this.skip()
    return this.position >= this.text.length
  }

  peek() {
    this.skip()
    return this.text[this.position]
  }

  nextWord() {
    this.skip()
    WORD.lastIndex = this.position
    const match = WORD.exec(this.text)
    return match ? match[0].toLowerCase() : null
  }

  word(...words) {
    const start = this.position
    for (const expected of words) {
      if (this.nextWord() !== expected) {
        this.position = start
        return false
      }
      this.position += expected.length
    }
    return true
  }

  expect(...words) {
    if (!this.word(...words)) this.fail(`expected "${words.join(' ')}"`)
  }

  oneOf(...words) {
    const found = words.find((word) => this.word(word))
    if (found === undefined) this.fail(`expected one of ${words.join(', ')}`)
    return found
  }

  punctuation(character) {
    if (this.peek() !== character) return false
    this.position++
    return true
  }

  identifier() {
    if (this.peek() === '"') {
      const end = quotedIdentifierEnd(this.text, this.position)
      const raw = this.text.slice(this.position, end)
      this.position = end
      return normalIdentifier(raw)
    }
    const word = this.nextWord()
    if (word === null) this.fail('expected a name')
    this.position += word.length
    return word
  }

  qualified() {
    const first = this.identifier()
    if (!this.punctuation('.')) return { schema: 'public', name: first }
    return { schema: first, name: this.identifier() }
  }

  group() {
    if (this.peek() !== '(') this.fail('expected "("')
    const end = groupEnd(this.text, this.position)
    const inner = this.text.slice(this.position + 1, end - 1)
    this.position = end
    return inner
  }

  list(read) {
    const items = [read()]
    while (this.punctuation(',')) items.push(read())
    return items
  }

  until(stopWords) {
    const start = this.position
    while (!this.done()) {
      const word = this.nextWord()
      if (word !== null && stopWords.has(word)) break
      const end = quotedEnd(this.text, this.position)
      if (end !== null) this.position = end
      else if (this.text[this.position] === '(')
        this.position = groupEnd(this.text, this.position)
      else this.position += word?.length ?? 1
    }
    return squash(this.text.slice(start, this.position))
  }

  rest() {
    this.skip()
    const rest = this.text.slice(this.position)
    this.position = this.text.length
    return rest
  }

  end() {
    if (!this.done()) this.fail(`unexpected "${snippet(this.rest())}"`)
  }
}

function normalType(text) {
  return squash(text)
    .toLowerCase()
    .replace(/^[a-z0-9_]+/, (base) => TYPE_ALIASES[base] ?? base)
}

const UNNAMED_TYPE =
  /^(?:double\s+precision|character\s+varying|bit\s+varying|timestamp|time|interval)\b/i
const ARGUMENT_MODES = new Set(['in', 'out', 'inout', 'variadic'])

function argumentTypes(text) {
  return splitTopLevel(text).flatMap((argument) => {
    let rest = argument.replace(/\s+(?:default\b|=).*$/is, '')
    let mode = 'in'
    const [first, ...others] = rest.split(' ')
    if (ARGUMENT_MODES.has(first.toLowerCase()) && others.length > 0) {
      mode = first.toLowerCase()
      rest = others.join(' ')
    }
    const words = rest.split(' ')
    if (words.length > 1 && !UNNAMED_TYPE.test(rest))
      rest = words.slice(1).join(' ')
    return mode === 'out' ? [] : [normalType(rest)]
  })
}

const functionKey = ({ schema, name }, types) =>
  `${schema}.${name}(${types.join(', ')})`

function searchPathSchemas(searchPath) {
  if (searchPath === null) return ['public']
  return searchPath
    .split(',')
    .map((entry) => normalIdentifier(entry.trim().replace(/^'(.*)'$/, '$1')))
    .filter((entry) => entry && entry !== '$user')
}

class Catalog {
  constructor() {
    this.schemas = new Map()
    this.tables = new Map()
    this.functions = new Map()
    this.roles = new Map()
    this.policies = new Map()
    this.memberships = new Map()
    this.files = new Map()
    this.file = null
    this.currentRole = null
  }

  touch(key) {
    this.files.set(key, this.file)
  }

  role(name) {
    if (name === 'PUBLIC') return name
    if (!this.roles.has(name)) {
      this.roles.set(name, { name, external: true, options: {} })
      this.touch(`role:${name}`)
    }
    return name
  }

  schema(name) {
    if (!this.schemas.has(name)) {
      this.schemas.set(name, {
        kind: 'schema',
        id: `schema:${name}`,
        key: name,
        name,
        external: true,
        acl: new Map(),
        aclFiles: new Map(),
      })
      this.touch(`schema:${name}`)
    }
    return this.schemas.get(name)
  }

  table({ schema, name }) {
    const key = `${schema}.${name}`
    if (!this.tables.has(key)) {
      this.schema(schema)
      this.tables.set(key, {
        kind: 'table',
        id: `table:${key}`,
        key,
        schema,
        name,
        external: true,
        createdIn: this.file,
        acl: new Map(),
        aclFiles: new Map(),
      })
      this.touch(`table:${key}`)
    }
    return this.tables.get(key)
  }

  ownTable(cursor, qualified) {
    const table = this.table(qualified)
    if (table.external)
      cursor.fail(`${table.key} is not a table these migrations create`)
    return table
  }

  functionAt(cursor) {
    const qualified = cursor.qualified()
    if (cursor.peek() === '(') {
      const key = functionKey(qualified, argumentTypes(cursor.group()))
      if (!this.functions.has(key)) {
        this.schema(qualified.schema)
        this.functions.set(key, {
          kind: 'function',
          id: `function:${key}`,
          key,
          schema: qualified.schema,
          name: qualified.name,
          external: true,
          createdIn: this.file,
          acl: new Map(),
          aclFiles: new Map(),
        })
        this.touch(`function:${key}`)
      }
      return this.functions.get(key)
    }
    const named = [...this.functions.values()].filter(
      (fn) => fn.schema === qualified.schema && fn.name === qualified.name,
    )
    if (named.length !== 1)
      cursor.fail(
        `${qualified.schema}.${qualified.name} needs its argument types to name one function`,
      )
    return named[0]
  }
}

function roleName(catalog, cursor) {
  const quoted = cursor.peek() === '"'
  const name = cursor.identifier()
  if (!quoted && name === 'public') return 'PUBLIC'
  if (
    !quoted &&
    ['current_role', 'current_user', 'session_user'].includes(name)
  )
    cursor.fail(`${name} is not a role name the projection can resolve`)
  return catalog.role(name)
}

const roleList = (catalog, cursor) =>
  cursor.list(() => roleName(catalog, cursor))

function changeAcl(catalog, object, role, privileges, change) {
  const held = object.acl.get(role) ?? new Map()
  const before = JSON.stringify([...held])
  for (const privilege of privileges) change(held, privilege)
  if (held.size > 0) object.acl.set(role, held)
  else object.acl.delete(role)
  if (JSON.stringify([...held]) !== before)
    object.aclFiles.set(role, catalog.file)
}

function privilegeNames(cursor) {
  return cursor.list(() => {
    const name = cursor.identifier()
    if (name === 'all') cursor.word('privileges')
    if (cursor.peek() === '(')
      cursor.fail('column privileges are not supported')
    return name
  })
}

function privilegesOn(cursor, object, names) {
  const allowed = PRIVILEGES[object.kind]
  if (names.includes('all')) return allowed
  for (const name of names)
    if (!allowed.includes(name))
      cursor.fail(`${name} is not a privilege on a ${object.kind}`)
  return names
}

const UNSUPPORTED_GRANT_TARGETS = [
  'all',
  'database',
  'domain',
  'foreign',
  'language',
  'large',
  'procedure',
  'routine',
  'sequence',
  'tablespace',
  'type',
]

function grantTargets(catalog, cursor) {
  const word = cursor.nextWord()
  if (UNSUPPORTED_GRANT_TARGETS.includes(word))
    cursor.fail(`privileges on ${word} are not supported`)
  if (cursor.word('schema'))
    return cursor.list(() => catalog.schema(cursor.identifier()))
  if (cursor.word('function'))
    return cursor.list(() => catalog.functionAt(cursor))
  cursor.word('table')
  return cursor.list(() => catalog.table(cursor.qualified()))
}

function grantTrailer(cursor) {
  if (cursor.word('granted', 'by')) cursor.identifier()
  if (!cursor.word('cascade')) cursor.word('restrict')
  cursor.end()
}

function membershipOptions(cursor) {
  const options = {}
  if (!cursor.word('with')) return options
  for (const [option, value] of cursor.list(() => [
    cursor.oneOf('admin', 'inherit', 'set'),
    cursor.oneOf('option', 'true', 'false'),
  ]))
    options[option] = value !== 'false'
  return Object.fromEntries(Object.entries(options).sort())
}

function grant(catalog, cursor) {
  cursor.expect('grant')
  const names = privilegeNames(cursor)
  if (cursor.word('on')) {
    const targets = grantTargets(catalog, cursor)
    cursor.expect('to')
    const roles = roleList(catalog, cursor)
    if (cursor.word('with', 'grant', 'option'))
      cursor.fail('with grant option is not supported')
    grantTrailer(cursor)
    for (const target of targets)
      for (const role of roles)
        changeAcl(
          catalog,
          target,
          role,
          privilegesOn(cursor, target, names),
          (held, privilege) => held.set(privilege, 'explicit'),
        )
    return
  }
  cursor.expect('to')
  const members = roleList(catalog, cursor)
  const options = membershipOptions(cursor)
  grantTrailer(cursor)
  for (const role of names.map((name) => catalog.role(name)))
    for (const member of members) {
      catalog.memberships.set(`${member}->${role}`, { member, role, options })
      catalog.touch(`member-of:${member}->${role}`)
    }
}

function revoke(catalog, cursor) {
  cursor.expect('revoke')
  for (const option of ['grant', 'admin', 'inherit', 'set'])
    if (cursor.word(option, 'option', 'for'))
      cursor.fail(`revoking ${option} option is not supported`)
  const names = privilegeNames(cursor)
  if (cursor.word('on')) {
    const targets = grantTargets(catalog, cursor)
    cursor.expect('from')
    const roles = roleList(catalog, cursor)
    grantTrailer(cursor)
    for (const target of targets)
      for (const role of roles)
        changeAcl(
          catalog,
          target,
          role,
          privilegesOn(cursor, target, names),
          (held, privilege) => held.delete(privilege),
        )
    return
  }
  cursor.expect('from')
  const members = roleList(catalog, cursor)
  grantTrailer(cursor)
  for (const role of names.map((name) => catalog.role(name)))
    for (const member of members) {
      catalog.memberships.delete(`${member}->${role}`)
      catalog.touch(`member-of:${member}->${role}`)
    }
}

const ROLE_OPTION =
  /^(no)?(bypassrls|createdb|createrole|inherit|login|replication|superuser)$/

function createRole(catalog, cursor) {
  cursor.expect('create', 'role')
  const name = cursor.identifier()
  if (catalog.roles.get(name)?.external === false)
    cursor.fail(`role ${name} already exists`)
  cursor.word('with')
  const options = {}
  while (!cursor.done()) {
    const option = ROLE_OPTION.exec(cursor.identifier())
    if (!option) cursor.fail('this role option is not supported')
    options[option[2]] = !option[1]
  }
  catalog.roles.set(name, {
    name,
    external: false,
    options: Object.fromEntries(Object.entries(options).sort()),
  })
  catalog.touch(`role:${name}`)
}

function createSchema(catalog, cursor) {
  cursor.expect('create', 'schema')
  const name = cursor.identifier()
  cursor.end()
  if (catalog.schemas.has(name)) cursor.fail(`schema ${name} already exists`)
  catalog.schema(name).external = false
}

function foreignKey(catalog, table, cursor, columns, name) {
  cursor.expect('references')
  const target = catalog.table(cursor.qualified())
  const referencedColumns =
    cursor.peek() === '('
      ? splitTopLevel(cursor.group()).map(normalIdentifier)
      : null
  const actions = { delete: 'no action', update: 'no action' }
  while (cursor.word('on')) {
    const event = cursor.oneOf('delete', 'update')
    actions[event] = ['no action', 'set null', 'set default'].find((action) =>
      cursor.word(...action.split(' ')),
    )
    actions[event] ??= cursor.oneOf('cascade', 'restrict')
  }
  if (columns.length !== 1)
    cursor.fail('foreign keys over several columns are not supported')
  if (table.foreignKeys.has(name))
    cursor.fail(`constraint ${name} already exists`)
  table.foreignKeys.set(name, {
    name,
    column: columns[0],
    target,
    referencedColumns,
    onDelete: actions.delete,
    onUpdate: actions.update,
    file: catalog.file,
  })
}

function tableConstraint(catalog, table, cursor) {
  const name = cursor.word('constraint') ? cursor.identifier() : null
  if (!cursor.word('foreign', 'key'))
    cursor.fail('only foreign key constraints are supported')
  const columns = splitTopLevel(cursor.group()).map(normalIdentifier)
  foreignKey(
    catalog,
    table,
    cursor,
    columns,
    name ?? `${table.name}_${columns[0]}_fkey`,
  )
  cursor.end()
}

const COLUMN_CLAUSE =
  /\s(?:check|collate|constraint|default|generated|not|null|primary|references|unique)\b/i

function column(catalog, table, cursor) {
  const name = cursor.identifier()
  const rest = squash(cursor.rest())
  const typeEnd = rest.search(COLUMN_CLAUSE)
  const type = normalType(typeEnd === -1 ? rest : rest.slice(0, typeEnd))
  let clauses = typeEnd === -1 ? '' : rest.slice(typeEnd + 1)
  const reference = clauses.search(/\b(?:constraint\s+\S+\s+)?references\b/i)
  if (reference !== -1) {
    const fk = new Cursor(clauses.slice(reference), cursor.file)
    const constraint = fk.word('constraint') ? fk.identifier() : null
    foreignKey(
      catalog,
      table,
      fk,
      [name],
      constraint ?? `${table.name}_${name}_fkey`,
    )
    clauses = squash(`${clauses.slice(0, reference)} ${fk.rest()}`)
  }
  return { name, type, clauses }
}

const TABLE_CONSTRAINT =
  /^(?:check|constraint|exclude|foreign|primary|unique)\b/i

function createTable(catalog, cursor) {
  cursor.expect('create', 'table')
  const qualified = cursor.qualified()
  const definitions = splitTopLevel(cursor.group())
  cursor.end()
  const key = `${qualified.schema}.${qualified.name}`
  if (catalog.tables.has(key)) cursor.fail(`table ${key} already exists`)
  const table = catalog.table(qualified)
  Object.assign(table, {
    external: false,
    rowLevelSecurity: false,
    columns: [],
    foreignKeys: new Map(),
  })
  for (const definition of definitions) {
    const part = new Cursor(definition, cursor.file)
    if (TABLE_CONSTRAINT.test(definition)) tableConstraint(catalog, table, part)
    else table.columns.push(column(catalog, table, part))
  }
  catalog.touch(table.id)
}

const TABLE_ACTIONS = {
  'enable row level security': (_catalog, table) => {
    table.rowLevelSecurity = true
  },
  'disable row level security': (_catalog, table) => {
    table.rowLevelSecurity = false
  },
  'drop constraint': (_catalog, table, cursor) => {
    const name = cursor.identifier()
    if (!cursor.word('cascade')) cursor.word('restrict')
    if (!table.foreignKeys.delete(name))
      cursor.fail(`${table.key} has no foreign key ${name} to drop`)
  },
  add: (catalog, table, cursor) => tableConstraint(catalog, table, cursor),
}

function alterTable(catalog, cursor) {
  cursor.expect('alter', 'table')
  cursor.word('only')
  const table = catalog.ownTable(cursor, cursor.qualified())
  for (const action of splitTopLevel(cursor.rest())) {
    const part = new Cursor(action, cursor.file)
    const form = Object.keys(TABLE_ACTIONS).find((words) =>
      part.word(...words.split(' ')),
    )
    if (form === undefined)
      part.fail('this alter table action is not supported')
    TABLE_ACTIONS[form](catalog, table, part)
    part.end()
  }
  catalog.touch(table.id)
}

const FUNCTION_OPTION_WORDS = new Set([
  'called',
  'cost',
  'external',
  'immutable',
  'language',
  'leakproof',
  'not',
  'parallel',
  'returns',
  'rows',
  'security',
  'set',
  'stable',
  'strict',
  'volatile',
  'window',
])

const ignore = () => {}

const FUNCTION_OPTIONS = {
  'returns null on null input': ignore,
  'called on null input': ignore,
  returns: (attributes, cursor) => {
    attributes.returns = normalType(cursor.until(FUNCTION_OPTION_WORDS))
  },
  language: (attributes, cursor) => {
    attributes.language = normalIdentifier(
      cursor.until(FUNCTION_OPTION_WORDS).replace(/^'(.*)'$/, '$1'),
    )
  },
  immutable: (attributes) => {
    attributes.volatility = 'immutable'
  },
  stable: (attributes) => {
    attributes.volatility = 'stable'
  },
  volatile: (attributes) => {
    attributes.volatility = 'volatile'
  },
  'external security definer': (attributes) => {
    attributes.securityDefiner = true
  },
  'security definer': (attributes) => {
    attributes.securityDefiner = true
  },
  'external security invoker': (attributes) => {
    attributes.securityDefiner = false
  },
  'security invoker': (attributes) => {
    attributes.securityDefiner = false
  },
  set: (attributes, cursor) => {
    const parameter = cursor.identifier()
    if (!cursor.punctuation('=')) cursor.expect('to')
    const value = cursor.until(FUNCTION_OPTION_WORDS)
    if (parameter === 'search_path') attributes.searchPath = value
  },
  strict: ignore,
  leakproof: ignore,
  'not leakproof': ignore,
  window: ignore,
  parallel: (_attributes, cursor) =>
    cursor.oneOf('safe', 'unsafe', 'restricted'),
  cost: (_attributes, cursor) => cursor.until(FUNCTION_OPTION_WORDS),
  rows: (_attributes, cursor) => cursor.until(FUNCTION_OPTION_WORDS),
}

function functionAttributes(text, file) {
  let options = ''
  let body = null
  for (const part of lex(text)) {
    const quoted = part.kind === 'dollar' || part.kind === 'string'
    if (quoted && body === null && /\bas\s*$/i.test(options)) {
      body =
        part.kind === 'string'
          ? part.text.slice(1, -1).replaceAll("''", "'")
          : part.text.slice(
              part.text.indexOf('$', 1) + 1,
              part.text.lastIndexOf('$', part.text.length - 2),
            )
      options = options.replace(/\bas\s*$/i, ' ')
    } else options += part.kind === 'comment' ? ' ' : part.text
  }
  const cursor = new Cursor(options, file)
  if (body === null) cursor.fail('a function needs a quoted body after "as"')
  const attributes = {
    returns: null,
    language: null,
    volatility: 'volatile',
    securityDefiner: false,
    searchPath: null,
    body,
  }
  while (!cursor.done()) {
    const form = Object.keys(FUNCTION_OPTIONS).find((words) =>
      cursor.word(...words.split(' ')),
    )
    if (form === undefined) cursor.fail('this function option is not supported')
    FUNCTION_OPTIONS[form](attributes, cursor)
  }
  if (attributes.returns === null || attributes.language === null)
    cursor.fail('a function needs "returns" and "language"')
  return attributes
}

function createFunction(catalog, cursor) {
  cursor.expect('create')
  const replace = cursor.word('or', 'replace')
  cursor.expect('function')
  const qualified = cursor.qualified()
  const key = functionKey(qualified, argumentTypes(cursor.group()))
  const attributes = functionAttributes(cursor.rest(), cursor.file)
  const existing = catalog.functions.get(key)
  if (existing && (existing.external || !replace))
    cursor.fail(`function ${key} already exists`)
  if (existing) Object.assign(existing, attributes)
  else {
    catalog.schema(qualified.schema)
    const owner = catalog.currentRole ?? catalog.role('postgres')
    catalog.functions.set(key, {
      kind: 'function',
      id: `function:${key}`,
      key,
      schema: qualified.schema,
      name: qualified.name,
      external: false,
      createdIn: catalog.file,
      ...attributes,
      owner,
      ownerFile: catalog.file,
      // PostgreSQL grants EXECUTE to PUBLIC on every new function.
      acl: new Map([['PUBLIC', new Map([['execute', 'default']])]]),
      aclFiles: new Map([['PUBLIC', catalog.file]]),
    })
  }
  catalog.touch(`function:${key}`)
}

function alterFunction(catalog, cursor) {
  cursor.expect('alter', 'function')
  const fn = catalog.functionAt(cursor)
  if (fn.external)
    cursor.fail(`${fn.key} is not a function these migrations create`)
  cursor.expect('owner', 'to')
  fn.owner = roleName(catalog, cursor)
  fn.ownerFile = catalog.file
  cursor.end()
}

function dropFunction(catalog, cursor) {
  cursor.expect('drop', 'function')
  const ifExists = cursor.word('if', 'exists')
  const signatures = cursor.list(() => {
    const qualified = cursor.qualified()
    return functionKey(qualified, argumentTypes(cursor.group()))
  })
  if (!cursor.word('cascade')) cursor.word('restrict')
  cursor.end()
  for (const key of signatures) {
    const fn = catalog.functions.get(key)
    if ((!fn || fn.external) && !ifExists)
      cursor.fail(`function ${key} does not exist`)
    catalog.functions.delete(key)
  }
}

function policyClauses(catalog, policy, cursor) {
  if (cursor.word('to')) policy.roles = roleList(catalog, cursor)
  if (cursor.word('using')) policy.using = squash(cursor.group())
  if (cursor.word('with', 'check')) policy.withCheck = squash(cursor.group())
  cursor.end()
}

function policyTarget(catalog, cursor) {
  const name = cursor.identifier()
  cursor.expect('on')
  const table = catalog.ownTable(cursor, cursor.qualified())
  return { name, table, key: `${table.key}/${name}` }
}

function createPolicy(catalog, cursor) {
  cursor.expect('create', 'policy')
  const { name, table, key } = policyTarget(catalog, cursor)
  if (catalog.policies.has(key)) cursor.fail(`policy ${key} already exists`)
  if (
    cursor.word('as') &&
    cursor.oneOf('permissive', 'restrictive') !== 'permissive'
  )
    cursor.fail('restrictive policies are not supported')
  const policy = {
    name,
    table,
    command: cursor.word('for')
      ? cursor.oneOf('all', 'select', 'insert', 'update', 'delete')
      : 'all',
    roles: ['PUBLIC'],
    using: null,
    withCheck: null,
  }
  policyClauses(catalog, policy, cursor)
  catalog.policies.set(key, policy)
  catalog.touch(`policy:${key}`)
}

function alterPolicy(catalog, cursor) {
  cursor.expect('alter', 'policy')
  const { key } = policyTarget(catalog, cursor)
  const policy = catalog.policies.get(key)
  if (!policy) cursor.fail(`policy ${key} does not exist`)
  if (cursor.word('rename')) cursor.fail('renaming a policy is not supported')
  policyClauses(catalog, policy, cursor)
  catalog.touch(`policy:${key}`)
}

function dropPolicy(catalog, cursor) {
  cursor.expect('drop', 'policy')
  const ifExists = cursor.word('if', 'exists')
  const { key } = policyTarget(catalog, cursor)
  if (!cursor.word('cascade')) cursor.word('restrict')
  cursor.end()
  if (!catalog.policies.delete(key) && !ifExists)
    cursor.fail(`policy ${key} does not exist`)
}

function setRole(catalog, cursor) {
  cursor.expect('set')
  if (!cursor.word('local')) cursor.word('session')
  cursor.expect('role')
  catalog.currentRole = cursor.word('none') ? null : roleName(catalog, cursor)
  cursor.end()
}

function resetRole(catalog, cursor) {
  cursor.expect('reset', 'role')
  cursor.end()
  catalog.currentRole = null
}

const HANDLERS = {
  'alter function': alterFunction,
  'alter policy': alterPolicy,
  'alter table': alterTable,
  'create function': createFunction,
  'create policy': createPolicy,
  'create role': createRole,
  'create schema': createSchema,
  'create table': createTable,
  do: ignore,
  'drop function': dropFunction,
  'drop policy': dropPolicy,
  grant,
  'reset role': resetRole,
  revoke,
  'set role': setRole,
}

function statementKind(statement) {
  const words = statement
    .replace(/^create\s+or\s+replace\s/i, 'create ')
    .replace(/^set\s+(?:local|session)\s/i, 'set ')
    .toLowerCase()
    .split(/[^a-z_]+/, 2)
  return [words.join(' '), words[0]].find((kind) =>
    Object.hasOwn(HANDLERS, kind),
  )
}

function interpret(catalog, file, text) {
  catalog.file = file
  catalog.currentRole = null
  for (const statement of statementsOf(text)) {
    const kind = statementKind(statement)
    if (kind === undefined)
      throw new Error(
        `${file}: no handler for this statement form; add one to HANDLERS in .github/projections/hosted-library/extract.mjs\n  in: ${snippet(statement)}`,
      )
    HANDLERS[kind](catalog, new Cursor(statement, file))
  }
}

const digest = (text) =>
  createHash('sha256').update(squash(text)).digest('hex').slice(0, 12)

function bodyEffects(catalog, fn) {
  const code = withoutLiterals(fn.body)
  const name = `(?:"(?:[^"]|"")+"|[A-Za-z_][A-Za-z0-9_$]*)`
  const qualifiedName = String.raw`(${name})(?:\s*\.\s*(${name}))?`
  const resolve = (first, second, known) => {
    const schemas = second
      ? [normalIdentifier(first)]
      : searchPathSchemas(fn.searchPath)
    const local = normalIdentifier(second ?? first)
    return schemas.flatMap((schema) => known(schema, local))
  }
  const calls = new Set()
  for (const match of code.matchAll(
    new RegExp(`${qualifiedName}\\s*\\(`, 'g'),
  )) {
    const found = resolve(match[1], match[2], (schema, local) =>
      [...catalog.functions.values()].filter(
        (candidate) => candidate.schema === schema && candidate.name === local,
      ),
    )
    if (found.length > 1)
      throw new Error(
        `${fn.key} calls ${match[0].slice(0, -1)}, which names several overloaded functions`,
      )
    for (const callee of found) calls.add(callee)
  }
  const tableAt = (match) =>
    resolve(match[1], match[2], (schema, local) => {
      const table = catalog.tables.get(`${schema}.${local}`)
      return table ? [table] : []
    })
  const reads = new Set()
  for (const match of code.matchAll(
    new RegExp(`(?<!\\bdelete\\s+)\\b(?:from|join)\\s+${qualifiedName}`, 'gi'),
  ))
    for (const table of tableAt(match)) reads.add(table)
  const writes = new Map()
  for (const [operation, pattern] of [
    ['delete', String.raw`\bdelete\s+from\s+(?:only\s+)?`],
    ['insert', String.raw`\binsert\s+into\s+`],
    ['update', String.raw`\bupdate\s+(?:only\s+)?`],
  ])
    for (const match of code.matchAll(
      new RegExp(pattern + qualifiedName, 'gi'),
    ))
      for (const table of tableAt(match))
        writes.set(table, new Set([...(writes.get(table) ?? []), operation]))
  return { calls, reads, writes }
}

function privilegesOf(held) {
  const privileges = [...held.keys()].sort()
  const inferred = [...held.values()].includes('default')
  return {
    privileges,
    origin: [...held.values()].every((origin) => origin === 'default')
      ? 'default'
      : 'explicit',
    inferred,
  }
}

function extraction(catalog) {
  const entities = {}
  const relationships = {}
  const evidence = (file) => [{ kind: 'file', source: file }]
  const roleId = (name) => `role:${name}`
  const relate = (id, kind, from, to, file, fields = {}) => {
    relationships[id] = { kind, from, to, ...fields, evidence: evidence(file) }
  }

  // A grant on an object these migrations didn't create takes effect only if the migration role
  // holds the grant option there; the `public` schema belongs to the database owner that runs them.
  const unowned = (object) =>
    object.external && !(object.kind === 'schema' && object.name === 'public')

  const grantsOn = (object) => {
    for (const [role, held] of object.acl) {
      const { privileges, origin, inferred } = privilegesOf(held)
      relate(
        `grant:${role}->${object.key}`,
        'grant',
        roleId(role),
        object.id,
        object.aclFiles.get(role),
        {
          data: { privileges, origin },
          ...(inferred || unowned(object) ? { confidence: 'inferred' } : {}),
        },
      )
    }
  }

  for (const schema of catalog.schemas.values()) {
    entities[schema.id] = {
      kind: 'module',
      label: schema.name,
      data: { external: schema.external },
      evidence: evidence(catalog.files.get(schema.id)),
    }
    grantsOn(schema)
  }

  for (const table of catalog.tables.values()) {
    const file = catalog.files.get(table.id)
    entities[table.id] = {
      kind: 'table',
      label: table.key,
      data: table.external
        ? { external: true }
        : {
            external: false,
            rowLevelSecurity: table.rowLevelSecurity,
            columns: table.columns.map(({ name, type, clauses }) => {
              const fk = [...table.foreignKeys.values()].find(
                (candidate) => candidate.column === name,
              )
              const reference = fk
                ? [
                    `references ${fk.target.key}${fk.referencedColumns ? `(${fk.referencedColumns.join(', ')})` : ''}`,
                    fk.onDelete === 'no action'
                      ? ''
                      : `on delete ${fk.onDelete}`,
                    fk.onUpdate === 'no action'
                      ? ''
                      : `on update ${fk.onUpdate}`,
                  ]
                : []
              return [name, type, clauses, ...reference]
                .filter(Boolean)
                .join(' ')
            }),
          },
      evidence: evidence(file),
    }
    relate(
      `contains:${table.schema}->${table.key}`,
      'contains',
      `schema:${table.schema}`,
      table.id,
      table.createdIn,
    )
    grantsOn(table)
    for (const fk of table.foreignKeys?.values() ?? []) {
      const id = `references:${table.key}->${fk.target.key}`
      if (relationships[id])
        throw new Error(`${table.key} has two foreign keys to ${fk.target.key}`)
      relate(id, 'references', table.id, fk.target.id, fk.file, {
        data: {
          constraint: fk.name,
          column: fk.column,
          referencedColumns: fk.referencedColumns,
          onDelete: fk.onDelete,
          onUpdate: fk.onUpdate,
        },
      })
    }
  }

  for (const fn of catalog.functions.values()) {
    const file = catalog.files.get(fn.id)
    entities[fn.id] = {
      kind: 'function',
      label: fn.key,
      data: fn.external
        ? { external: true }
        : {
            returns: fn.returns,
            language: fn.language,
            volatility: fn.volatility,
            securityDefiner: fn.securityDefiner,
            searchPath: fn.searchPath,
            bodyDigest: digest(fn.body),
          },
      evidence: evidence(file),
    }
    relate(
      `contains:${fn.schema}->${fn.key}`,
      'contains',
      `schema:${fn.schema}`,
      fn.id,
      fn.createdIn,
    )
    grantsOn(fn)
    if (fn.external) continue
    if (fn.securityDefiner)
      relate(
        `runs-as:${fn.key}->${fn.owner}`,
        'runs-as',
        fn.id,
        roleId(fn.owner),
        fn.ownerFile,
      )
    const { calls, reads, writes } = bodyEffects(catalog, fn)
    for (const callee of calls)
      relate(`calls:${fn.key}->${callee.key}`, 'calls', fn.id, callee.id, file)
    for (const table of reads)
      relate(`reads:${fn.key}->${table.key}`, 'reads', fn.id, table.id, file)
    for (const [table, operations] of writes)
      relate(
        `writes:${fn.key}->${table.key}`,
        'writes',
        fn.id,
        table.id,
        file,
        {
          data: { operations: [...operations].sort() },
        },
      )
  }

  for (const [key, policy] of catalog.policies)
    for (const role of policy.roles)
      relate(
        `policy:${key}/${role}`,
        'policy',
        roleId(role),
        policy.table.id,
        catalog.files.get(`policy:${key}`),
        {
          data: {
            policy: policy.name,
            command: policy.command,
            using: policy.using,
            withCheck: policy.withCheck,
          },
        },
      )

  for (const [key, { member, role, options }] of catalog.memberships)
    relate(
      `member-of:${key}`,
      'member-of',
      roleId(member),
      roleId(role),
      catalog.files.get(`member-of:${key}`),
      {
        data: options,
      },
    )

  const fromPublic = Object.values(relationships).filter(
    (relationship) => relationship.from === 'role:PUBLIC',
  )
  for (const role of catalog.roles.values())
    entities[roleId(role.name)] = {
      kind: 'role',
      label: role.name,
      data: { external: role.external, ...role.options },
      evidence: evidence(catalog.files.get(roleId(role.name))),
    }
  if (fromPublic.length > 0)
    entities['role:PUBLIC'] = {
      kind: 'role',
      label: 'PUBLIC',
      data: { pseudoRole: true },
      evidence: evidence(
        fromPublic
          .map((relationship) => relationship.evidence[0].source)
          .sort()[0],
      ),
    }
  return { entities, relationships }
}

try {
  if (!request.subjectMatches(MIGRATIONS)) result({ schema: SCHEMA })
  else {
    const catalog = new Catalog()
    const pattern = /^supabase\/migrations\/[^/]+\.sql$/
    for (const file of request
      .files()
      .filter((path) => pattern.test(path))
      .sort())
      interpret(catalog, file, readFileSync(join(request.root, file), 'utf8'))
    result({ schema: SCHEMA, ...extraction(catalog) })
  }
} catch (error) {
  console.error(`hosted-library: ${error.message}`)
  process.exitCode = 1
}
