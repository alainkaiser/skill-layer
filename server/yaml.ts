import { isScalar, parseDocument, visit } from 'yaml'

/**
 * Parses YAML 1.2 strictly and rejects duplicate keys. The yaml package's own
 * uniqueKeys check compares each new key with every earlier one, which let a
 * crafted file with thousands of keys block the process for seconds, so the
 * same rule is checked here with one set per mapping.
 */
export function parseYaml(source: string): unknown {
  const document = parseDocument(source, { strict: true, uniqueKeys: false })
  if (document.errors.length || document.warnings.length)
    throw new Error('Invalid YAML')
  visit(document, {
    Map(_, map) {
      const keys = new Set<unknown>()
      for (const { key } of map.items) {
        if (!isScalar(key)) continue
        if (keys.has(key.value)) throw new Error('Invalid YAML')
        keys.add(key.value)
      }
    },
  })
  return document.toJS({ maxAliasCount: 50 })
}
