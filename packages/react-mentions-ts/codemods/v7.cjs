// pnpm exec jscodeshift -t path/to/v7.cjs --extensions=tsx,jsx src
// Migrate static Mention definitions without changing persisted markup. A trigger or markup
// held in a const of the same file is read from there, and each definition becomes a module
// constant below the imports.
module.exports = function migrate(file, api, options = {}) {
  const j = api.jscodeshift
  // recast normalizes line endings to LF before assigning AST offsets, so the edits are found
  // in LF text and made in the file's own, which keeps the line endings of all they don't touch.
  const source = file.source.replace(/\r\n?/g, '\n')
  const returns = Array.from(file.source.matchAll(/\r\n/g), (match, count) => match.index - count)
  const original = (offset) => offset + returns.filter((at) => at < offset).length
  const eol = /\r?\n/.exec(file.source)?.[0] ?? '\n'
  const root = j(source)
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
      .filter((imp) => imp.source.value === library.source.value && imp.importKind !== 'type')
      .flatMap((imp) => imp.specifiers)
      .find((spec) => spec.importKind !== 'type' && spec.imported?.name === name)?.local?.name
  const component = local('Mention') || options.component
  if (!component) {
    return
  }
  const edits = []
  const constants = new Map()
  const definitions = new Map()
  // The end of the line containing `from`, unless more code follows there. One comment may.
  const endOfLineIfClear = (from) => {
    const newline = source.indexOf('\n', from)
    const end = newline === -1 ? source.length : newline
    const rest = source.slice(from, end).trim()
    const comment =
      rest.startsWith('//') || (rest.startsWith('/*') && rest.indexOf('*/', 2) === rest.length - 2)
    return rest === '' || comment ? end : undefined
  }
  // Where the serializers go, and most definitions with them: below the imports that open
  // the file, so that they are set before any other code of the module runs. An import
  // further down is hoisted and stays where it is. In a file that opens with other code,
  // they go above that code.
  const statements = root.get().node.program.body
  const other = statements.findIndex((statement) => statement.type !== 'ImportDeclaration')
  const opening = other === -1 ? statements.length : other
  const above = opening === 0
  const top = above
    ? statements[0].start
    : (endOfLineIfClear(statements[opening - 1].end) ?? statements[opening - 1].end)
  // The definitions to declare, by the place each goes.
  const placed = new Map()
  const factory = local('createMarkupSerializer') || 'createMarkupSerializer'
  const read = (node) => file.source.slice(original(node.start), original(node.end))
  const attr = (node, name) => node.attributes.find((item) => item.name?.name === name)
  const expr = (attribute) => attribute?.value?.expression ?? attribute?.value
  const literal = (node) => (typeof node?.value === 'string' ? node.value : undefined)
  // Quoted JSX text over several lines: compilers differ in what they make of the line break.
  const spansLines = (attribute) =>
    literal(attribute?.value) !== undefined && read(attribute.value).includes('\n')
  // The format 6.0.0 stores for a trigger with no markup. A trigger that looks like a template
  // gets the default one.
  const formatOf = (trigger = '@') =>
    (/__(?:id|display)__/u.test(trigger) ? '@' : trigger) + '[__display__](__id__)'
  // The node whose code sees this declaration. ast-types gives every name inside a function or
  // the module to the whole of it, but all save a var or a parameter belong to their block. For
  // a switch that is its list of cases: the value it tests does not see their names.
  const regionOf = (declared, scope) => {
    for (let path = declared.parent; path && path.node !== scope.node; path = path.parent) {
      const { type, kind } = path.node
      if (/^(?:Class|Function)Declaration$/u.test(type) || /^(?:const|let|using)$/u.test(kind)) {
        do {
          path = path.parent
        } while (/^(?:Export\w+Declaration|LabeledStatement)$/u.test(path.node.type))
        return path.node.type === 'SwitchCase' ? path.parentPath.value : path.node
      }
    }
    return scope.node
  }
  // The declaration of a name that the code at this path sees, and its scope. The innermost
  // region wins; one that declares the name twice has no single declaration.
  const lookup = (path, name) => {
    const around = []
    for (let at = path; at; at = at.parentPath) {
      around.push(at.value)
    }
    for (let scope = path.scope?.lookup(name); scope; scope = scope.parent?.lookup(name)) {
      const bindings = scope.getBindings()
      const depths = new Map()
      for (const declared of Object.hasOwn(bindings, name) ? bindings[name] : []) {
        const depth = around.indexOf(regionOf(declared, scope))
        if (depth !== -1) {
          depths.set(depth, [...(depths.get(depth) ?? []), declared])
        }
      }
      if (depths.size) {
        const nearest = depths.get(Math.min(...depths.keys()))
        return nearest.length === 1 ? { declared: nearest[0], scope } : undefined
      }
    }
    return undefined
  }
  const binding = (path, name) => lookup(path, name)?.declared
  // Follow a name to the value of its const in this file, and to the place whose names that
  // value reads: a name inside it can mean something else where the element is. An import,
  // a parameter or a reassigned variable has no value to read here, and comes back as the
  // name it is. The names and bindings followed come back too.
  const resolve = (path, node) => {
    const names = []
    const bindings = []
    for (let hops = 0; hops < 5; hops++) {
      while (/^(TSAs|TSSatisfies|TSNonNull|Parenthesized)Expression$/u.test(node?.type)) {
        node = node.expression
      }
      const declared = node?.type === 'Identifier' ? binding(path, node.name) : undefined
      const declarator = declared?.parent.node
      if (
        declarator?.type !== 'VariableDeclarator' ||
        declarator.id !== declared.node ||
        declared.parent.parent.node.kind !== 'const' ||
        !declarator.init
      ) {
        break
      }
      names.push(node.name)
      bindings.push(declared)
      path = declared
      node = declarator.init
    }
    return { node, path, names, bindings }
  }
  // Target identifier names written by an assignment left-hand side (plain or destructured).
  const patternNames = (node, names = []) => {
    if (!node) return names
    switch (node.type) {
      case 'Identifier':
        names.push(node.name)
        break
      case 'AssignmentPattern':
        patternNames(node.left, names)
        break
      case 'RestElement':
        patternNames(node.argument, names)
        break
      case 'ArrayPattern':
        for (const element of node.elements) patternNames(element, names)
        break
      case 'ObjectPattern':
        for (const prop of node.properties) {
          patternNames(prop.type === 'RestElement' ? prop : prop.value, names)
        }
        break
      default:
        break
    }
    return names
  }
  // Whether the file sets or deletes a field of what this binding holds, as in `team.kind = '@'`:
  // the object then is not what its const declares.
  const mutated = (target) => {
    const name = target.node.name
    const writes = root
      .find(j.AssignmentExpression, {
        left: { type: 'MemberExpression', object: { type: 'Identifier', name } },
      })
      .paths()
    if (writes.some((assignment) => binding(assignment, name) === target)) {
      return true
    }
    const deletes = root
      .find(j.UnaryExpression, {
        operator: 'delete',
        argument: { type: 'MemberExpression', object: { type: 'Identifier', name } },
      })
      .paths()
    return deletes.some((exprPath) => binding(exprPath, name) === target)
  }
  // Whether this binding is assigned to anywhere in the file, including destructuring.
  const assigned = (target, name) =>
    root
      .find(j.AssignmentExpression)
      .paths()
      .some(
        (assignment) =>
          patternNames(assignment.node.left).includes(name) && binding(assignment, name) === target
      )
  // Whether the name called at this path is the library's export, under any local name.
  const exported = (path, callee, name) => {
    const specifier = binding(path, callee.name)?.parent
    return (
      specifier?.node.type === 'ImportSpecifier' &&
      specifier.node.imported?.name === name &&
      specifier.parent.node.source.value === library.source.value
    )
  }
  const isSerializerFactory = (callPath, callee) =>
    callee?.type === 'Identifier' &&
    (exported(callPath, callee, 'createMarkupSerializer') ||
      (Boolean(options.factoryInScope) &&
        !local('createMarkupSerializer') &&
        callee.name === factory &&
        !callPath.scope?.lookup(factory)))
  // A regex literal, new RegExp(...) or the library's makeTriggerRegex(...), and not a
  // function of the file's own that goes by one of those names.
  const pattern = ({ node, path }) =>
    Boolean(node?.regex) ||
    node?.type === 'RegExpLiteral' ||
    ((node?.type === 'NewExpression' || node?.type === 'CallExpression') &&
      node.callee.type === 'Identifier' &&
      (node.callee.name === 'RegExp'
        ? !path.scope.lookup('RegExp')
        : exported(path, node.callee, 'makeTriggerRegex')))
  const statementOf = (path) => {
    while (path.parent && path.parent.node.type !== 'Program') {
      path = path.parent
    }
    return path.parent ? path.node : undefined
  }
  // Where a definition is declared so that it is set as early as its parts were read
  // before, whenever the component first runs: with the serializers, or below the const of
  // the module that holds its displayTransform. Undefined for a transform that is not a
  // name the module sets once, such as one made inside the component.
  const placeOf = (path, transform) => {
    if (!transform) {
      return top
    }
    const { declared, scope } =
      (transform.type === 'Identifier' && lookup(path, transform.name)) || {}
    const statement = declared && statementOf(declared)
    if (!statement || !scope.isGlobal) {
      return undefined
    }
    const declaration = statement.declaration ?? statement
    if (statement.type === 'ImportDeclaration') {
      return top
    }
    if (declaration.type === 'FunctionDeclaration') {
      // A function that is assigned to later would be read here before that.
      return assigned(declared, transform.name) ? undefined : top
    }
    if (
      declaration.type !== 'VariableDeclaration' ||
      declaration.kind !== 'const' ||
      declaration.declarations.length !== 1
    ) {
      return undefined
    }
    return endOfLineIfClear(statement.end)
  }
  // The edits that take out these attributes with the blanks that set them apart, or with the
  // whole of their lines where nothing else is on them.
  const removals = (attributes) => {
    const runs = []
    for (const { start, end } of attributes.filter(Boolean).sort((a, b) => a.start - b.start)) {
      const last = runs.at(-1)
      if (last && /^[\t ]*$/u.test(source.slice(last.end, start))) {
        last.end = end
      } else {
        runs.push({ start, end })
      }
    }
    return runs.map(({ start, end }) => {
      let from = start
      while (/[\t ]/u.test(source[from - 1])) {
        from -= 1
      }
      let to = end
      while (/[\t ]/u.test(source[to])) {
        to += 1
      }
      if (source[from - 1] === '\n') {
        return source[to] === '\n' ? [from, to + 1, ''] : [start, to, '']
      }
      // The blanks before it stay when they are all that parts its neighbours.
      return /[\s/>]/u.test(source[end]) ? [from, end, ''] : [start, end, '']
    })
  }
  const groups = new Map()
  root.find(j.JSXOpeningElement, { name: { name: component } }).forEach((path) => {
    const element = path.node
    const container = path.parent.parent.node
    const group = groups.get(container) ?? []
    groups.set(container, group)
    const definition = attr(element, 'definition')
    if (definition) {
      // A definition or serializer may be a constant, as this transform writes them. Its
      // fields are read where it is declared.
      const object = resolve(path, expr(definition))
      const properties = object.node?.properties
      const field = (name) =>
        resolve(
          object.path,
          properties?.find((property) => (property.key?.name ?? property.key?.value) === name)
            ?.value
        )
      const writer = field('serializer')
      const template =
        writer.node?.type === 'CallExpression' &&
        isSerializerFactory(writer.path, writer.node.callee)
          ? literal(resolve(writer.path, writer.node.arguments[0]).node)
          : undefined
      const dynamic =
        properties?.some((property) => property.computed || !property.key) ||
        object.bindings.some(mutated) ||
        element.attributes.some((attribute) => attribute.type === 'JSXSpreadAttribute')
      group.push({
        existing: true,
        kind: dynamic ? undefined : literal(field('kind').node),
        template,
      })
      return
    }
    const triggerValue = resolve(path, expr(attr(element, 'trigger')))
    const trigger = triggerValue.node ? literal(triggerValue.node) : '@'
    const markup = expr(attr(element, 'markup'))
    const transform = expr(attr(element, 'displayTransform'))
    const markupResolved = markup ? resolve(path, markup) : undefined
    const base = markupResolved ? literal(markupResolved.node) : formatOf(trigger)
    const markupName = markupResolved?.names[0]
    const uncertain =
      element.attributes.some((attribute) => attribute.type === 'JSXSpreadAttribute') ||
      spansLines(attr(element, 'trigger')) ||
      spansLines(attr(element, 'markup')) ||
      (trigger === undefined && !pattern(triggerValue) && !markup)
    group.push({ path, element, trigger, base, markup, markupName, transform, uncertain })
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
      const { path, element, trigger, markup, markupName, transform, base } = item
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
            source.includes('mentionSerializer' + suffix) ||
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
        fields.push('displayTransform: ' + read(transform))
      }
      edits.push(...removals([attr(element, 'markup'), attr(element, 'displayTransform')]))
      if (markupName && base !== undefined) {
        // Its text is copied: a serializer is declared before the constant is set.
        api.report(
          'Remove ' +
            markupName +
            ' if nothing else reads it: line ' +
            element.loc.start.line +
            ' no longer does'
        )
      }
      // A stable definition is a module constant. One whose parts exist only inside the
      // component stays where it is, with its serializer already a constant.
      const transformPlace = placeOf(path, transform)
      const place = base === undefined ? undefined : transformPlace
      let value = '{' + fields.join(', ') + '}'
      if (place !== undefined) {
        const text = '{ ' + fields.join(', ') + ' }'
        let name = definitions.get(text)
        if (name === undefined) {
          let suffix = definitions.size + 1
          while (
            source.includes('mentionDefinition' + suffix) ||
            [...definitions.values()].includes('mentionDefinition' + suffix)
          ) {
            suffix++
          }
          name = 'mentionDefinition' + suffix
          definitions.set(text, name)
          placed.set(place, [...(placed.get(place) ?? []), 'const ' + name + ' = ' + text])
        }
        value = name
      } else if (transform && transformPlace === undefined) {
        api.report(
          'Keep displayTransform stable between renders at line ' +
            element.loc.start.line +
            ': its definition stays inline'
        )
      }
      edits.push([
        element.typeParameters?.end ?? element.name.end,
        element.typeParameters?.end ?? element.name.end,
        ' definition={' + value + '}',
      ])
    }
  }
  if (!edits.length) {
    return
  }
  // A statement that starts like these would carry on the declaration above it.
  const closed = (at, text) => {
    const next = statements.find((statement) => statement.start >= at)
    return text + (next && /[([`+\-/<]/u.test(source[next.start]) ? ';' : '')
  }
  for (const [at, declarations] of placed) {
    if (at !== top) {
      const line = source.slice(source.lastIndexOf('\n', at - 1) + 1)
      const indent = eol + /^[\t ]*/u.exec(line)[0]
      edits.push([at, at, closed(at, indent + declarations.join(indent))])
    }
  }
  const declarations = Array.from(
    constants,
    ([template, name]) => 'const ' + name + ' = ' + factory + '(' + JSON.stringify(template) + ')'
  ).concat(placed.get(top) ?? [])
  if (declarations.length) {
    if (constants.size && !local('createMarkupSerializer') && !options.factoryInScope) {
      declarations.unshift(
        'import { createMarkupSerializer } from ' + JSON.stringify(library.source.value)
      )
    }
    // The block takes the indentation of what it goes above.
    let margin = top
    while (source[margin - 1] === ' ' || source[margin - 1] === '\t') {
      margin -= 1
    }
    const indent = eol + source.slice(margin, top)
    edits.push([
      top,
      top,
      above
        ? closed(top, declarations.join(indent)) + indent
        : eol + closed(top, declarations.join(eol)) + eol,
    ])
  }
  // From the end of the file up. Of two edits at one place, what is taken out goes before what
  // is put in.
  return edits
    .sort((a, b) => b[0] - a[0] || b[1] - a[1])
    .reduce(
      (text, [start, end, replacement]) =>
        text.slice(0, original(start)) + replacement + text.slice(original(end)),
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
