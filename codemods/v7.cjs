// pnpm exec jscodeshift -t path/to/v7.cjs --extensions=tsx,jsx src
// Migrate static Mention definitions without changing persisted markup.
module.exports = function migrate(file, api, options = {}) {
  const j = api.jscodeshift
  const root = j(file.source)
  const imports = root.find(j.ImportDeclaration).nodes()
  const library = imports.find(
    (node) =>
      node.source.value === (options.library || 'react-mentions-ts') &&
      node.importKind !== 'type' &&
      (options.component || node.specifiers.some((spec) => spec.imported?.name === 'Mention'))
  )
  if (!library) {
    return
  }
  const local = (name) =>
    imports
      .filter(
        (source) => source.source.value === library.source.value && source.importKind !== 'type'
      )
      .flatMap((source) => source.specifiers)
      .find((spec) => spec.importKind !== 'type' && spec.imported?.name === name)?.local?.name
  const component = local('Mention') || options.component
  if (!component) {
    return
  }
  const edits = []
  const constants = new Map()
  const factory = local('createMarkupSerializer') || 'createMarkupSerializer'
  const read = (node) => file.source.slice(node.start, node.end)
  const attr = (node, name) => node.attributes.find((item) => item.name?.name === name)
  const expr = (attribute) => attribute?.value?.expression ?? attribute?.value
  const literal = (node) => (typeof node?.value === 'string' ? node.value : undefined)
  const groups = new Map()
  root.find(j.JSXOpeningElement, { name: { name: component } }).forEach((path) => {
    const element = path.node
    const container = path.parent.parent.node
    const group = groups.get(container) ?? []
    groups.set(container, group)
    const definition = attr(element, 'definition')
    if (definition) {
      const properties = expr(definition)?.properties
      const field = (name) =>
        properties?.find((property) => (property.key?.name ?? property.key?.value) === name)?.value
      const writer = field('serializer')
      const template =
        writer?.type === 'CallExpression' && writer.callee.name === factory
          ? literal(writer.arguments[0])
          : undefined
      const dynamic =
        properties?.some((property) => property.computed || !property.key) ||
        element.attributes.some((attribute) => attribute.type === 'JSXSpreadAttribute')
      group.push({ existing: true, kind: dynamic ? undefined : literal(field('kind')), template })
      return
    }
    const triggerNode = expr(attr(element, 'trigger'))
    const trigger = triggerNode ? literal(triggerNode) : '@'
    const markup = expr(attr(element, 'markup'))
    const transform = expr(attr(element, 'displayTransform'))
    const base = markup ? literal(markup) : (trigger ?? '@') + '[__display__](__id__)'
    const uncertain =
      element.attributes.some((attribute) => attribute.type === 'JSXSpreadAttribute') ||
      (trigger === undefined &&
        !triggerNode?.regex &&
        triggerNode?.type !== 'RegExpLiteral' &&
        !markup)
    group.push({ element, trigger, base, markup, transform, uncertain })
  })
  for (const siblings of groups.values()) {
    const group = siblings.filter((item) => !item.existing)
    if (group.length === 0) continue
    const reserved = new Set(siblings.map((item) => (item.existing ? item.kind : item.trigger)))
    const existing = new Set(siblings.filter((item) => item.existing).map((item) => item.kind))
    if (
      existing.has(undefined) ||
      group.some(
        ({ uncertain, base }) => uncertain || (base === undefined && !options.serializerExpressions)
      )
    ) {
      api.report(
        'Review dynamic definition, markup, trigger or spread at line ' +
          group[0].element.loc.start.line +
          ' with its siblings'
      )
      continue
    }
    if (!planWriterTemplates(siblings, group)) {
      api.report(
        'Review legacy writer numbering with siblings at line ' + group[0].element.loc.start.line
      )
      continue
    }
    for (const item of group) {
      const { element, trigger, markup, transform, base } = item
      const duplicate =
        existing.has(trigger) || group.filter((other) => other.trigger === trigger).length > 1
      const shared =
        item.template !== undefined ||
        (base !== undefined && group.filter((other) => other.base === base).length > 1)
      if (attr(element, 'onAdd') || attr(element, 'onRemove')) {
        api.report('Move child callbacks to onMentionsChange at line ' + element.loc.start.line)
      }
      if (!duplicate && !shared && trigger !== undefined && !markup && !transform) {
        continue
      }
      if (
        shared &&
        markup &&
        group.filter((other) => other.markup && other.base === base).length > 1
      ) {
        api.report('Review identical explicit templates at line ' + element.loc.start.line)
      }
      let kind = trigger
      if (duplicate || kind === undefined) {
        let suffix = group.indexOf(item) + 1
        do {
          kind = (trigger ?? 'mention') + '-' + String(suffix++)
        } while (reserved.has(kind))
      }
      reserved.add(kind)
      let serializer
      if (base !== undefined) {
        const template = item.template ?? base
        if (!constants.has(template)) {
          let suffix = constants.size + 1
          while (
            file.source.includes('mentionSerializer' + suffix) ||
            [...constants.values()].includes('mentionSerializer' + suffix)
          ) {
            suffix++
          }
          constants.set(template, 'mentionSerializer' + suffix)
        }
        serializer = constants.get(template)
      } else {
        serializer = read(markup)
      }
      const fields = ['kind: ' + JSON.stringify(kind), 'serializer: ' + serializer]
      if (transform) {
        if (transform.type.endsWith('FunctionExpression')) {
          api.report(
            'Keep displayTransform stable between renders at line ' + element.loc.start.line
          )
        }
        fields.push('displayTransform: ' + read(transform))
      }
      for (const name of ['markup', 'displayTransform']) {
        const node = attr(element, name)
        if (node) {
          edits.push([node.start, node.end, ''])
        }
      }
      edits.push([
        element.typeParameters?.end ?? element.name.end,
        element.typeParameters?.end ?? element.name.end,
        ' definition={{' + fields.join(', ') + '}}',
      ])
    }
  }
  if (!edits.length) {
    return
  }
  if (constants.size) {
    const declarations = Array.from(
      constants,
      ([template, name]) => 'const ' + name + ' = ' + factory + '(' + JSON.stringify(template) + ')'
    )
    if (!local('createMarkupSerializer') && !options.factoryInScope) {
      declarations.unshift(
        'import { createMarkupSerializer } from ' + JSON.stringify(library.source.value)
      )
    }
    const at = imports.at(-1).end
    edits.push([at, at, '\n' + declarations.join('\n') + '\n'])
  }
  return edits
    .sort((a, b) => b[0] - a[0])
    .reduce(
      (source, [start, end, text]) => source.slice(0, start) + text + source.slice(end),
      file.source
    )
}
module.exports.parser = 'tsx'

// Plan storage before changing any sibling. v6 counted all matching
// formats but advanced the ordinal only for automatic writers.
function planWriterTemplates(siblings, group) {
  const automatic = new Set(group.filter((item) => !item.markup).map((item) => item.base))
  for (const base of automatic) {
    let ordinal = 0
    let shared = group.filter((item) => item.base === base).length > 1
    let unknown = false
    for (const item of siblings) {
      if (item.existing || (item.markup && item.base === undefined)) {
        if (item.template === undefined) {
          unknown = true
        } else if (item.template === base) {
          shared = true
        } else if (
          item.template.startsWith(base + '|') &&
          /^\d+$/u.test(item.template.slice(base.length + 1))
        ) {
          if (unknown || item.template !== base + '|' + String(ordinal)) return false
          ordinal++
          shared = true
        }
      } else if (item.base === base && !item.markup) {
        if (unknown) return false
        item.ordinal = ordinal++
      }
    }
    if (unknown && !shared) return false
    if (shared) {
      for (const item of group) {
        if (item.base === base && !item.markup) item.template = base + '|' + String(item.ordinal)
      }
    }
  }
  return true
}
