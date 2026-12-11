// Extractor for the "http-surface" projection: the routes, security response
// headers and session cookie of the two servers this repository ships, read
// statically from their TypeScript source (nothing is built or run).
//
// Each fact source has one small reader in `readers` below. A reader whose
// anchor exists but that finds nothing fails, naming its file, so a refactor
// that breaks the matching is noticed instead of drawing an empty surface.
import { readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { request, result } from '@githubnext/projections-sdk/extractor'

const LOCAL_SERVER = 'server/http.ts'
const ROUTE_CONFIG = 'app/routes.ts'
const AUTH_SERVICE = 'app/services/auth.server.ts'
const DOCUMENT_ENTRY = 'app/entry.server.tsx'

const SURFACES = {
  local: { anchor: LOCAL_SERVER, label: 'Local server' },
  hosted: { anchor: AUTH_SERVICE, label: 'Hosted app' },
}

const SECURITY_HEADERS = new Set(
  [
    'Access-Control-Allow-Credentials',
    'Access-Control-Allow-Headers',
    'Access-Control-Allow-Methods',
    'Access-Control-Allow-Origin',
    'Cache-Control',
    'Clear-Site-Data',
    'Content-Disposition',
    'Content-Security-Policy',
    'Content-Security-Policy-Report-Only',
    'Cross-Origin-Embedder-Policy',
    'Cross-Origin-Opener-Policy',
    'Cross-Origin-Resource-Policy',
    'Origin-Agent-Cluster',
    'Permissions-Policy',
    'Referrer-Policy',
    'Strict-Transport-Security',
    'Vary',
    'X-Content-Type-Options',
    'X-Frame-Options',
    'X-Permitted-Cross-Domain-Policies',
  ].map((name) => name.toLowerCase()),
)

class ExtractionError extends Error {}

function fail(message) {
  throw new ExtractionError(message)
}

// Source scanning: `code` is the file with the insides of strings, template
// literals, regular expressions and comments blanked (same offsets), so
// brackets and patterns are matched on code only and literals read from text.

const REGEX_AFTER = new Set([
  '',
  ...'(,=:[!&|?{;+-*%~^>',
  'return',
  'typeof',
  'case',
  'do',
  'else',
  'in',
  'of',
  'void',
  'yield',
  'await',
  'delete',
  'throw',
  'new',
  'instanceof',
])

function mask(text, path) {
  const out = text.split('')
  const unreadable = (at, what) =>
    fail(`${path}: could not read ${what} at offset ${at}`)
  const blank = (from, to) => {
    for (let k = from; k < to; k += 1) if (out[k] !== '\n') out[k] = ' '
  }
  const quoted = (at) => {
    let k = at + 1
    while (text[k] !== text[at]) {
      if (k >= text.length || text[k] === '\n') unreadable(at, 'a string')
      k += text[k] === '\\' ? 2 : 1
    }
    return k + 1
  }
  const template = (at) => {
    let k = at + 1
    while (text[k] !== '`') {
      if (k >= text.length) unreadable(at, 'a template literal')
      if (text[k] === '\\') k += 2
      else if (text.startsWith('${', k)) k = scan(k + 2, true) + 1
      else k += 1
    }
    return k + 1
  }
  const regex = (at) => {
    let k = at + 1
    let inClass = false
    while (inClass || text[k] !== '/') {
      if (k >= text.length || text[k] === '\n')
        unreadable(at, 'a regular expression')
      if (text[k] === '\\') k += 1
      else if (text[k] === '[') inClass = true
      else if (text[k] === ']') inClass = false
      k += 1
    }
    k += 1
    while (/[a-z]/i.test(text[k] ?? '')) k += 1
    return k
  }
  const scan = (from, nested) => {
    let depth = 0
    let previous = ''
    let k = from
    while (k < text.length) {
      const c = text[k]
      if (text.startsWith('//', k)) {
        const end = text.indexOf('\n', k)
        const stop = end === -1 ? text.length : end
        blank(k, stop)
        k = stop
      } else if (text.startsWith('/*', k)) {
        const end = text.indexOf('*/', k + 2)
        if (end === -1) unreadable(k, 'a comment')
        blank(k, end + 2)
        k = end + 2
      } else if (c === '"' || c === "'" || c === '`') {
        const end = c === '`' ? template(k) : quoted(k)
        blank(k + 1, end - 1)
        k = end
        previous = 'value'
      } else if (c === '/' && REGEX_AFTER.has(previous)) {
        const end = regex(k)
        blank(k + 1, end)
        k = end
        previous = 'value'
      } else if (/[\w$]/.test(c)) {
        let end = k
        while (/[\w$]/.test(text[end] ?? '')) end += 1
        previous = text.slice(k, end)
        k = end
      } else {
        if (nested && c === '{') depth += 1
        if (nested && c === '}') {
          if (depth === 0) return k
          depth -= 1
        }
        if (!/\s/.test(c)) previous = c
        k += 1
      }
    }
    if (nested) unreadable(from, 'a template expression')
    return k
  }
  scan(0, false)
  return out.join('')
}

const ESCAPES = { n: '\n', r: '\r', t: '\t', 0: '\0' }

function stringValue(text, at) {
  const quote = text[at]
  let value = ''
  let k = at + 1
  while (text[k] !== quote) {
    if (text[k] === '\\') {
      value += ESCAPES[text[k + 1]] ?? text[k + 1]
      k += 2
    } else if (quote === '`' && text.startsWith('${', k)) {
      let depth = 0
      let end = k + 2
      while (depth > 0 || text[end] !== '}') {
        if (text[end] === '{') depth += 1
        if (text[end] === '}') depth -= 1
        end += 1
      }
      value += `{${text.slice(k + 2, end).trim()}}`
      k = end + 1
    } else {
      value += text[k]
      k += 1
    }
  }
  return { value, end: k + 1 }
}

const CLOSERS = new Map([
  ['(', ')'],
  ['[', ']'],
  ['{', '}'],
])

class Source {
  constructor(path) {
    this.path = path
    this.text = readFileSync(join(request.root, path), 'utf8')
    this.code = mask(this.text, path)
  }

  whole() {
    return { start: 0, end: this.text.length }
  }

  *find(pattern, range = this.whole()) {
    pattern.lastIndex = range.start
    for (let match = pattern.exec(this.text); match; ) {
      if (match.index >= range.end) return
      if (this.code[match.index] === this.text[match.index]) yield match
      pattern.lastIndex = match.index + 1
      match = pattern.exec(this.text)
    }
  }

  first(pattern, range) {
    for (const match of this.find(pattern, range)) return match
  }

  closing(open) {
    const stack = []
    for (let k = open; k < this.code.length; k += 1) {
      const c = this.code[k]
      if (CLOSERS.has(c)) stack.push(CLOSERS.get(c))
      else if (c === ')' || c === ']' || c === '}') {
        if (stack.pop() !== c) fail(`${this.path}: unbalanced ${c} at ${k}`)
        if (stack.length === 0) return k
      }
    }
    fail(`${this.path}: unclosed ${this.code[open]} at ${open}`)
  }

  trim(start, end) {
    let from = start
    let to = end
    while (from < to && /\s/.test(this.code[from])) from += 1
    while (to > from && /\s/.test(this.code[to - 1])) to -= 1
    return { start: from, end: to }
  }

  slice(range) {
    return this.text.slice(range.start, range.end)
  }

  split(range, separator = ',') {
    const parts = []
    let depth = 0
    let from = range.start
    for (let k = range.start; k < range.end; k += 1) {
      const c = this.code[k]
      if (CLOSERS.has(c)) depth += 1
      else if (c === ')' || c === ']' || c === '}') depth -= 1
      else if (c === separator && depth === 0) {
        parts.push(this.trim(from, k))
        from = k + 1
      }
    }
    parts.push(this.trim(from, range.end))
    return parts.filter((part) => part.end > part.start)
  }

  args(open) {
    return this.split({ start: open + 1, end: this.closing(open) })
  }

  literal(range) {
    if (!`'"\``.includes(this.text[range.start])) return undefined
    const { value, end } = stringValue(this.text, range.start)
    return end === range.end ? value : undefined
  }

  properties(range) {
    const inside = this.trim(range.start + 1, this.closing(range.start))
    const properties = new Map()
    for (const part of this.split(inside)) {
      const colon = this.code.indexOf(':', part.start)
      if (colon === -1 || colon >= part.end) continue
      const key = this.slice(this.trim(part.start, colon))
      properties.set(key, this.trim(colon + 1, part.end))
    }
    return properties
  }

  functionBody(name) {
    const declaration = this.first(
      new RegExp(`\\b(?:function\\s+${name}\\s*\\(|const\\s+${name}\\b)`, 'g'),
    )
    if (!declaration) return undefined
    let at = declaration.index + declaration[0].length
    if (declaration[0].endsWith('(')) at = this.closing(at - 1) + 1
    else at = this.code.indexOf('=>', this.closing(this.code.indexOf('(', at)))
    const open = this.code.indexOf('{', at)
    return { start: open, end: this.closing(open) + 1 }
  }

  *conditions(range = this.whole()) {
    for (const match of this.find(/\bif\s*\(/g, range)) {
      const open = match.index + match[0].length - 1
      const close = this.closing(open)
      const after = this.trim(close + 1, this.code.length)
      const block =
        this.code[after.start] === '{'
          ? { start: after.start, end: this.closing(after.start) + 1 }
          : undefined
      yield {
        start: open + 1,
        end: close,
        block,
        consequent: block ?? this.statement(after.start),
      }
    }
  }

  statement(start) {
    let end = start
    let depth = 0
    while (end < this.code.length && (depth > 0 || this.code[end] !== '\n')) {
      if (CLOSERS.has(this.code[end])) depth += 1
      else if (')]}'.includes(this.code[end])) depth -= 1
      end += 1
    }
    return this.trim(start, end)
  }

  constant(name, range = this.whole()) {
    const match = this.first(new RegExp(`\\bconst\\s+${name}\\s*=`, 'g'), range)
    return match && this.statement(match.index + match[0].length)
  }
}

const within = (range, index) => index >= range.start && index < range.end

const quotedValues = (source, pattern, range) =>
  [...source.find(pattern, range)].map((match) => ({
    index: match.index,
    value: match.at(-1),
  }))

// A header or cookie value: a string literal, a constant holding one, or a
// call to a function that returns one or an array of them joined. Request-time
// parts become `{expression}` placeholders.
function evaluate(source, range, lookup) {
  const text = source.slice(range)
  const literal = source.literal(range)
  if (literal !== undefined) return literal
  if (/^[A-Za-z_$][\w$]*$/.test(text)) {
    const constant = source.constant(text)
    if (constant) return evaluate(source, constant, lookup)
  }
  const call = /^([A-Za-z_$][\w$]*)\s*\(/.exec(text)
  if (
    call &&
    source.closing(range.start + call[0].length - 1) === range.end - 1
  )
    for (const candidate of lookup) {
      const body = candidate.functionBody(call[1])
      if (!body) continue
      const returned = candidate.first(/\breturn\b/g, body)
      if (returned)
        return evaluate(
          candidate,
          candidate.trim(returned.index + 6, body.end - 1),
          lookup,
        )
    }
  if (source.code[range.start] === '[') {
    const close = source.closing(range.start)
    const join = /^\.join\(/.exec(source.code.slice(close + 1, range.end))
    if (join) {
      const open = close + join[0].length
      const [separator] = source.args(open)
      const items = source.split({ start: range.start + 1, end: close })
      const values = items.map((item) => source.literal(item))
      if (
        source.closing(open) === range.end - 1 &&
        separator &&
        values.every((value) => value !== undefined)
      )
        return values.join(source.literal(separator))
    }
  }
  fail(`${source.path}: cannot read the value \`${text}\``)
}

function arithmetic(text) {
  const tokens = text.replaceAll('_', '').match(/\d+|[-+*()]|\S/g) ?? []
  let k = 0
  const atom = () => {
    const token = tokens[k++]
    if (token === '(') {
      const value = sum()
      if (tokens[k++] !== ')') return Number.NaN
      return value
    }
    return /^\d+$/.test(token ?? '') ? Number(token) : Number.NaN
  }
  const product = () => {
    let value = atom()
    while (tokens[k] === '*') {
      k += 1
      value *= atom()
    }
    return value
  }
  const sum = () => {
    let value = product()
    while (tokens[k] === '+' || tokens[k] === '-') {
      const sign = tokens[k++] === '+' ? 1 : -1
      value += sign * product()
    }
    return value
  }
  const value = sum()
  return k === tokens.length ? value : Number.NaN
}

// Header calls: `<receiver>.setHeader('Name', value)` or `headers.set(...)`
// with a literal name. Calls that pass the name as a variable are skipped.
function headerCalls(source, pattern, range, lookup) {
  const headers = []
  for (const match of source.find(pattern, range)) {
    const [name, value] = source.args(match.index + match[0].length - 1)
    const literalName = name && source.literal(name)
    if (literalName === undefined || !value) continue
    if (!SECURITY_HEADERS.has(literalName.toLowerCase())) continue
    headers.push({
      name: literalName,
      value: evaluate(source, value, lookup),
      source: source.path,
    })
  }
  return headers
}

// Header objects (`headers: { 'Name': value }`) in `range`, as a route's own
// `new Response(body, { headers })` passes them.
function headerObjects(source, range) {
  const headers = []
  for (const match of source.find(/\bheaders\s*:\s*\{/g, range))
    for (const [key, value] of source.properties({
      start: match.index + match[0].length - 1,
    })) {
      const name = key.replace(/^(['"])(.*)\1$/, '$2')
      if (!SECURITY_HEADERS.has(name.toLowerCase())) continue
      headers.push({
        name,
        value: evaluate(source, value, [source]),
        source: source.path,
      })
    }
  return headers
}

function readLocalBinding({ local }) {
  const listen = local.first(/\.listen\(/g)
  if (!listen) return []
  const [first, second] = local.args(listen.index + listen[0].length - 1)
  const callback = (range) =>
    /^(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|[\w$]+\s*=>)/.test(
      local.slice(range),
    )
  const host =
    first && local.code[first.start] === '{'
      ? local.properties(first).get('host')
      : second && !callback(second)
        ? second
        : undefined
  return [
    {
      fact: 'binding',
      surface: 'local',
      host: host
        ? (local.literal(host) ?? `{${local.slice(host)}}`)
        : 'all interfaces',
      source: local.path,
    },
  ]
}

function readLocalRoutes({ local }) {
  const routes = []
  const claimed = new Set()
  const statics = []
  let api
  for (const condition of local.conditions()) {
    const paths = quotedValues(
      local,
      /\bpath\s*===\s*(['"])(.*?)\1/g,
      condition,
    )
    const prefix = quotedValues(
      local,
      /\bpath\.startsWith\(\s*(['"])(.*?)\1\s*\)/g,
      condition,
    )
    const methods = quotedValues(
      local,
      /\brequest\.method\s*===\s*(['"])([A-Z]+)\1/g,
      condition,
    )
    const excluded = quotedValues(
      local,
      /\brequest\.method\s*!==\s*(['"])([A-Z]+)\1/g,
      condition,
    )
    if (prefix.length === 1 && condition.block) {
      for (const path of paths) claimed.add(path.value)
      const header = local.first(
        /\brequest\.headers\[\s*(['"])(.*?)\1\s*\]\s*!==\s*(['"])(.*?)\3/g,
        condition.block,
      )
      api = {
        block: condition.block,
        guard: header && `requires header ${header[2]}: ${header[4]}`,
      }
    } else if (paths.length && methods.length === 1 && !excluded.length) {
      for (const path of paths) {
        claimed.add(path.value)
        routes.push({
          index: condition.start,
          method: methods[0].value,
          path: path.value,
        })
      }
    } else if (excluded.length && !paths.length && !prefix.length) {
      statics.push({ index: condition.start, methods: excluded })
    }
  }
  for (const { value } of quotedValues(local, /\bpath\s*===\s*(['"])(.*?)\1/g))
    if (!claimed.has(value))
      fail(`${local.path}: path '${value}' is compared but read as no route`)
  if (statics.length > 1)
    fail(`${local.path}: more than one method guard outside the API routes`)
  const facts = routes.map(({ index, method, path }) => ({
    fact: 'route',
    surface: 'local',
    method,
    path,
    guard: api && within(api.block, index) ? api.guard : undefined,
    source: local.path,
  }))
  for (const { methods } of statics) {
    const names = methods.map(({ value }) => value)
    const dotfiles = local.first(
      /\.some\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\1\.startsWith\(\s*(['"])\.\2\s*\)\s*\)/g,
    )
    facts.push({
      fact: 'route',
      surface: 'local',
      method: names.includes('GET') ? 'GET' : names[0],
      path: '/*',
      guard: [`${names.join(' or ')} only`, dotfiles && 'dotfile paths 404']
        .filter(Boolean)
        .join('; '),
      source: local.path,
    })
  }
  return facts
}

function readLocalHeaders({ local }) {
  return headerCalls(local, /\b\w+\.setHeader\(/g, local.whole(), [local]).map(
    (header) => ({
      fact: 'header',
      surface: 'local',
      ...header,
      scope: 'surface',
    }),
  )
}

const EXPORT_PATTERN =
  /^export\s+(?:default\b|(?:async\s+)?function\s+(loader|action)\b|const\s+(loader|action)\b)/gm

function routeModules(config) {
  const modules = []
  for (const call of config.find(/\b(index|route|layout|prefix)\s*\(/g)) {
    const kind = call[1]
    const args = config.args(call.index + call[0].length - 1)
    if (kind === 'layout' || kind === 'prefix' || args.length > 2)
      fail(`${config.path}: nested route configuration (${kind}) is not read`)
    const values = args.map((arg) => config.literal(arg))
    if (values.includes(undefined))
      fail(`${config.path}: ${kind}() with a computed argument is not read`)
    const [path, file] = kind === 'index' ? ['', values[0]] : values
    modules.push({
      path: `/${path}`,
      file: posix.join(posix.dirname(config.path), file),
    })
  }
  return modules
}

// Operations a loader or action serves, from `params.<name> === 'value'`
// (and the `!==` form that leaves one value), with the method from the same
// condition, else GET for a loader, else the action's `request.method !==`
// guard.
function operations(module, kind, params, claimed) {
  const body = module.functionBody(kind)
  if (!body) return []
  const found = []
  let methodGuard
  for (const condition of module.conditions(body)) {
    const ops = [
      ...module.find(
        /\bparams\.(\w+)\s*(?:===|!==)\s*(['"])(.*?)\2/g,
        condition,
      ),
    ]
    const equal = quotedValues(
      module,
      /\brequest\.method\s*===\s*(['"])([A-Z]+)\1/g,
      condition,
    )
    const excluded = quotedValues(
      module,
      /\brequest\.method\s*!==\s*(['"])([A-Z]+)\1/g,
      condition,
    )
    if (!ops.length && excluded.length === 1 && !equal.length)
      methodGuard = excluded[0].value
    const headers = ops.length
      ? headerObjects(module, condition.consequent)
      : []
    for (const op of ops) {
      if (!params.includes(op[1]))
        fail(`${module.path}: params.${op[1]} is not a route parameter`)
      claimed.add(op.index)
      found.push({
        param: op[1],
        value: op[3],
        method: equal[0]?.value,
        headers,
      })
    }
  }
  const account = module.first(
    /\brequireAccount\(\s*\w+\s*(?:,\s*(\w+)\s*)?\)/g,
    body,
  )
  let accountGuard
  if (account?.[1]) {
    const expected = module.constant(account[1], body)
    const from = expected && module.slice(expected)
    const query = from && /searchParams\.get\(\s*(['"])(.*?)\1\s*\)/.exec(from)
    const header = from && /headers\.get\(\s*(['"])(.*?)\1\s*\)/.exec(from)
    accountGuard = `session account must match ${
      query ? `?${query[2]}` : header ? `${header[2]} header` : `{${from}}`
    }`
  } else if (account) accountGuard = 'signed-in account required'
  const guard = [methodGuard && `${methodGuard} only`, accountGuard]
    .filter(Boolean)
    .join('; ')
  return found.map((op) => {
    const method = op.method ?? (kind === 'loader' ? 'GET' : methodGuard)
    if (!method)
      fail(`${module.path}: cannot tell the method of ${kind} '${op.value}'`)
    return { ...op, method, guard: guard || undefined }
  })
}

function readHostedRoutes({ config, modules }) {
  const facts = []
  for (const { path, file } of routeModules(config)) {
    const module = modules.get(file)
    if (!module)
      fail(
        `${config.path}: route module ${file} is missing or outside execution.scope`,
      )
    const exported = new Set(
      [...module.text.matchAll(EXPORT_PATTERN)].map(
        (match) => match[1] ?? match[2] ?? 'default',
      ),
    )
    const params = path
      .split('/')
      .filter((segment) => segment.startsWith(':'))
      .map((segment) => segment.slice(1).replace(/\?$/, ''))
    const route = (method, routePath, guard) =>
      facts.push({
        fact: 'route',
        surface: 'hosted',
        method,
        path: routePath,
        guard,
        document: method === 'GET' && exported.has('default'),
        source: module.path,
      })
    if (params.length) {
      const claimed = new Set()
      for (const kind of ['loader', 'action']) {
        const ops = operations(module, kind, params, claimed)
        for (const op of ops) {
          const opPath = path.replace(`:${op.param}`, op.value)
          route(op.method, opPath, op.guard)
          for (const header of op.headers)
            facts.push({
              fact: 'header',
              surface: 'hosted',
              ...header,
              scope: 'route',
              route: `route:hosted:${op.method} ${opPath}`,
            })
        }
        if (exported.has(kind) && !ops.length)
          route(kind === 'loader' ? 'GET' : 'POST', path)
      }
      for (const match of module.find(
        /\bparams\.(\w+)\s*(?:===|!==)\s*(['"])(.*?)\2/g,
      ))
        if (!claimed.has(match.index))
          fail(
            `${module.path}: params.${match[1]} '${match[3]}' is compared outside a loader or action condition`,
          )
    } else {
      if (exported.has('loader') || exported.has('default')) route('GET', path)
      if (exported.has('action')) route('POST', path)
    }
  }
  return facts
}

function readHostedHeaders({ auth, entry }) {
  const middleware = auth.functionBody('authMiddleware')
  if (!middleware)
    fail(`${auth.path}: no authMiddleware, so the hosted headers can't be read`)
  const pattern = /\b\w*[Hh]eaders\.set\(/g
  const facts = headerCalls(auth, pattern, middleware, [auth]).map(
    (header) => ({ ...header, scope: 'surface' }),
  )
  if (entry)
    for (const header of headerCalls(entry, pattern, entry.whole(), [
      entry,
      auth,
    ]))
      facts.push({ ...header, scope: 'documents' })
  return facts.map((header) => ({
    fact: 'header',
    surface: 'hosted',
    ...header,
  }))
}

function maxAgeOf(auth, range) {
  const text = auth.slice(range)
  const ternary = /^[^?]*?\?(?![.?])\s*([^:]+?)\s*:\s*(.+)$/s.exec(text)
  const branch = ternary
    ? ternary[1].trim() === '0'
      ? ternary[2]
      : ternary[2].trim() === '0'
        ? ternary[1]
        : undefined
    : text
  const name = branch?.trim()
  const resolved = /^[A-Za-z_$][\w$]*$/.test(name ?? '')
    ? auth.constant(name)
    : undefined
  const value = arithmetic(resolved ? auth.slice(resolved) : (name ?? ''))
  if (!Number.isFinite(value))
    fail(`${auth.path}: cannot evaluate the session cookie maxAge \`${text}\``)
  return value
}

function readSessionCookie({ auth }) {
  const options = auth.first(/\bcookieOptions\s*:\s*\{/g)
  if (!options) return []
  const properties = auth.properties({
    start: options.index + options[0].length - 1,
  })
  const read = (key) => {
    const range = properties.get(key)
    if (!range) return undefined
    const text = auth.slice(range)
    if (text === 'true' || text === 'false') return text === 'true'
    const literal = auth.literal(range)
    if (literal !== undefined) return literal
    if (/^\w+\.startsWith\(\s*(['"])https:\1\s*\)$/.test(text))
      return 'https origins'
    return `{${text.replace(/\s+/g, ' ')}}`
  }
  let maxAge = properties.has('maxAge')
    ? maxAgeOf(auth, properties.get('maxAge'))
    : 'library default'
  for (const call of auth.find(/\bserializeCookieHeader\(/g)) {
    const [, , third] = auth.args(call.index + call[0].length - 1)
    if (third && auth.code[third.start] === '{') {
      const override = auth.properties(third).get('maxAge')
      if (override) maxAge = maxAgeOf(auth, override)
    }
  }
  return [
    {
      fact: 'cookie',
      surface: 'hosted',
      httpOnly: read('httpOnly') ?? 'library default',
      sameSite: read('sameSite') ?? 'library default',
      secure: read('secure') ?? 'library default',
      maxAge,
      source: auth.path,
    },
  ]
}

const readers = [
  {
    surface: 'local',
    name: 'listen address',
    files: [LOCAL_SERVER],
    read: readLocalBinding,
  },
  {
    surface: 'local',
    name: 'routes',
    files: [LOCAL_SERVER],
    read: readLocalRoutes,
  },
  {
    surface: 'local',
    name: 'security headers',
    files: [LOCAL_SERVER],
    read: readLocalHeaders,
  },
  {
    surface: 'hosted',
    name: 'routes',
    files: [ROUTE_CONFIG],
    read: readHostedRoutes,
  },
  {
    surface: 'hosted',
    name: 'security headers',
    files: [AUTH_SERVICE, DOCUMENT_ENTRY],
    read: readHostedHeaders,
  },
  {
    surface: 'hosted',
    name: 'session cookie',
    files: [AUTH_SERVICE],
    read: readSessionCookie,
  },
]

const evidence = (sources) =>
  [...new Set(sources)].sort().map((source) => ({ kind: 'file', source }))

function build(facts, present) {
  const entities = {}
  const relationships = {}
  const contain = (surface, id) => {
    relationships[`contains:surface:${surface}->${id}`] = {
      kind: 'contains',
      from: `surface:${surface}`,
      to: id,
      confidence: 'inferred',
    }
  }
  const of = (fact) => facts.filter((item) => item.fact === fact)
  for (const surface of present) {
    const binding = of('binding').find((item) => item.surface === surface)
    const label = SURFACES[surface].label
    entities[`surface:${surface}`] = {
      kind: 'module',
      label: binding ? `${label} (${binding.host})` : label,
      data: binding ? { host: binding.host } : {},
      evidence: evidence([SURFACES[surface].anchor]),
      confidence: 'inferred',
    }
  }
  const documents = []
  for (const route of of('route')) {
    const id = `route:${route.surface}:${route.method} ${route.path}`
    const existing = entities[id]
    entities[id] = {
      kind: 'route',
      label: `${route.method} ${route.path}`,
      data: existing?.data ?? {
        method: route.method,
        path: route.path,
        ...(route.guard ? { guard: route.guard } : {}),
      },
      evidence: evidence([
        ...(existing?.evidence ?? []).map((item) => item.source),
        route.source,
      ]),
      confidence: 'inferred',
    }
    contain(route.surface, id)
    if (route.document) documents.push(id)
  }
  const headers = new Map()
  for (const header of of('header')) {
    const id = `header:${header.surface}:${header.name}`
    headers.set(id, [...(headers.get(id) ?? []), header])
  }
  // A header set on every response of a surface is contained only. One set on
  // some responses (documents, or one route's own) is also drawn from those
  // routes, with its value on the edge when it differs from the header's.
  for (const [id, sets] of headers) {
    const surface = sets[0].surface
    const wide = sets.filter((header) => header.scope === 'surface')
    const scoped = sets.filter((header) => header.scope !== 'surface')
    const wideValues = new Set(wide.map((header) => header.value))
    if (wideValues.size > 1)
      fail(
        `${id} is set to different values on every response in ${[
          ...new Set(wide.map((header) => header.source)),
        ].join(' and ')}`,
      )
    const scopedValues = new Set(scoped.map((header) => header.value))
    const value = wide.length
      ? wide[0].value
      : scopedValues.size === 1
        ? scoped[0].value
        : 'varies by route'
    entities[id] = {
      kind: 'response-header',
      label: sets[0].name,
      data: { value },
      evidence: evidence(sets.map((header) => header.source)),
      confidence: 'inferred',
    }
    contain(surface, id)
    for (const header of scoped) {
      if (wide.length && header.value === value) continue
      const routes =
        header.scope === 'documents'
          ? documents.filter((route) => route.startsWith(`route:${surface}:`))
          : [header.route]
      for (const route of routes)
        relationships[`sets:${route}->${id}`] = {
          kind: 'sets',
          from: route,
          to: id,
          data: header.value === value ? {} : { value: header.value },
          evidence: evidence([header.source]),
          confidence: 'inferred',
        }
    }
  }
  for (const cookie of of('cookie')) {
    const id = `cookie:${cookie.surface}:session`
    entities[id] = {
      kind: 'cookie',
      label: 'Session cookie',
      data: {
        httpOnly: cookie.httpOnly,
        sameSite: cookie.sameSite,
        secure: cookie.secure,
        maxAge: cookie.maxAge,
      },
      evidence: evidence([cookie.source]),
      confidence: 'inferred',
    }
    contain(cookie.surface, id)
  }
  return { entities, relationships }
}

function main() {
  const present = Object.entries(SURFACES)
    .filter(([, { anchor }]) => request.subjectExists(anchor))
    .map(([surface]) => surface)
  if (!present.length) {
    result({ schema: 'architecture/v0' })
    return
  }
  const files = new Set(request.files())
  const open = (path) => (files.has(path) ? new Source(path) : undefined)
  const sources = {}
  if (present.includes('local')) sources.local = open(LOCAL_SERVER)
  if (present.includes('hosted')) {
    sources.auth = open(AUTH_SERVICE)
    sources.entry = open(DOCUMENT_ENTRY)
    sources.config =
      open(ROUTE_CONFIG) ??
      fail(`${ROUTE_CONFIG} is missing beside ${AUTH_SERVICE}`)
    sources.modules = new Map(
      routeModules(sources.config)
        .filter(({ file }) => files.has(file))
        .map(({ file }) => [file, new Source(file)]),
    )
  }
  const facts = []
  for (const reader of readers) {
    if (!present.includes(reader.surface)) continue
    const found = reader.read(sources)
    if (!found.length)
      fail(
        `the ${reader.surface} ${reader.name} reader found nothing in ${reader.files
          .filter((file) => files.has(file))
          .join(', ')}`,
      )
    facts.push(...found)
  }
  result({ schema: 'architecture/v0', ...build(facts, present) })
}

try {
  main()
} catch (error) {
  if (!(error instanceof ExtractionError)) throw error
  process.stderr.write(`http-surface: ${error.message}\n`)
  process.exitCode = 1
}
