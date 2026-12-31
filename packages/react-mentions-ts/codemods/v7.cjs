// pnpm exec jscodeshift -t path/to/v7.cjs --extensions=tsx,jsx src
// Migrate static Mention definitions without changing persisted markup. A trigger or markup
// held in a const of the same file is read from there, and each definition becomes a module
// constant below the imports.
const findLastValueImportSpecifier = (imports, sourceValue) =>
  imports
    .filter(
      (node) =>
        node.source.value === sourceValue &&
        node.importKind !== 'type' &&
        node.specifiers.some(
          (specifier) => specifier.type === 'ImportSpecifier' && specifier.importKind !== 'type'
        )
    )
    .flatMap((node) => node.specifiers)
    .findLast((specifier) => specifier.type === 'ImportSpecifier')

module.exports = function migrate(file, api, options = {}) {
  const j = api.jscodeshift
  // recast normalizes line endings to LF before assigning AST offsets, so the edits are found
  // in LF text and made in the file's own, which keeps the line endings of all they don't touch.
  // It also leaves out a byte order mark that opens the file.
  const mark = file.source.startsWith('\uFEFF') ? 1 : 0
  const source = file.source.slice(mark).replace(/\r\n?/g, '\n')
  const returns = Array.from(
    file.source.matchAll(/\r\n/g),
    (match, count) => match.index - count - mark
  )
  const original = (offset) => {
    let lo = 0
    let hi = returns.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (returns[mid] < offset) lo = mid + 1
      else hi = mid
    }
    return offset + lo + mark
  }
  // The file's first LF or CRLF. A lone CR counts only in a file with neither: elsewhere it is
  // a stray character, and lines joined with it show as one.
  const eol = /\r?\n/.exec(file.source)?.[0] ?? (file.source.includes('\r') ? '\r' : '\n')
  // recast writes each line's indentation anew as spaces before it parses, a tab as `tabWidth`
  // of them. With a width of 1 the text keeps its length, and the offsets are the file's.
  const root = j(source, { tabWidth: 1 })
  const specifierName = (node) => node?.name ?? node?.value
  const imports = root.find(j.ImportDeclaration).nodes()
  const library = imports.find(
    (node) =>
      node.source.value === (options.library || 'react-mentions-ts') &&
      node.importKind !== 'type' &&
      (options.component ||
        node.specifiers.some((spec) => specifierName(spec.imported) === 'Mention'))
  )
  if (!library) {
    return
  }
  const local = (name) =>
    imports
      .filter((imp) => imp.source.value === library.source.value && imp.importKind !== 'type')
      .flatMap((imp) => imp.specifiers)
      .find((spec) => spec.importKind !== 'type' && specifierName(spec.imported) === name)?.local
      ?.name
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
    literal(attribute?.value) !== undefined &&
    source.slice(attribute.value.start, attribute.value.end).includes('\n')
  // The format 6.0.0 stores for a trigger with no markup. A trigger that looks like a template
  // gets the default one.
  const formatOf = (trigger = '@') =>
    (/__(?:id|display)__/u.test(trigger) ? '@' : trigger) + '[__display__](__id__)'
  // Walk all identifier paths bound or written by a pattern (plain, destructured, or TS param).
  const walkPattern = (patternPath, visit) => {
    const node = patternPath?.value
    if (!node) return
    switch (node.type) {
      case 'Identifier':
        visit(patternPath)
        break
      case 'AssignmentPattern':
        walkPattern(patternPath.get('left'), visit)
        break
      case 'RestElement':
        walkPattern(patternPath.get('argument'), visit)
        break
      case 'TSParameterProperty':
        walkPattern(patternPath.get('parameter'), visit)
        break
      case 'ArrayPattern':
        patternPath.get('elements').each((elementPath) => walkPattern(elementPath, visit))
        break
      case 'ObjectPattern':
        patternPath.get('properties').each((propPath) => {
          walkPattern(
            propPath.value?.type === 'RestElement' ? propPath : propPath.get('value'),
            visit
          )
        })
        break
      default:
        break
    }
  }
  const addBinding = (map, idPath) => {
    if (idPath?.value?.type !== 'Identifier') return
    const name = idPath.value.name
    const list = map.get(name)
    if (list) list.push(idPath)
    else map.set(name, [idPath])
  }
  const addPattern = (map, patternPath) => walkPattern(patternPath, (id) => addBinding(map, id))
  // Whether a namespace is a value at run time, by TypeScript's rule: not when it holds only
  // types, and names it imports for its own use.
  const isInstantiatedNamespace = (node) => {
    const body = node?.body
    if (!body) return false
    if (body.type === 'TSModuleDeclaration') return isInstantiatedNamespace(body)
    if (body.type !== 'TSModuleBlock') return false
    return body.body.some((statement) => {
      const inner = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
      if (!inner) return false
      if (inner.type === 'TSModuleDeclaration') return isInstantiatedNamespace(inner)
      if (inner.type === 'TSImportEqualsDeclaration') return Boolean(inner.isExport)
      return !/^(?:TS(?:TypeAlias|Interface)Declaration|ImportDeclaration|EmptyStatement)$/u.test(
        inner.type
      )
    })
  }
  // Whether this path is in a part marked `declare`, where all but an import is exported
  // unless the block has an explicit export list.
  const ambient = (at) => {
    for (let path = at; path; path = path.parent) {
      if (path.node.declare) return true
    }
    return false
  }
  const collectLexicalStmt = (map, stmtPath) => {
    const node = stmtPath?.value
    if (!node) return
    switch (node.type) {
      case 'ExportNamedDeclaration':
      case 'ExportDefaultDeclaration':
        if (node.declaration) collectLexicalStmt(map, stmtPath.get('declaration'))
        break
      case 'LabeledStatement':
        collectLexicalStmt(map, stmtPath.get('body'))
        break
      case 'ImportDeclaration':
        if (node.importKind !== 'type') {
          stmtPath.get('specifiers').each((specPath) => {
            if (specPath.value?.importKind !== 'type') addBinding(map, specPath.get('local'))
          })
        }
        break
      case 'TSImportEqualsDeclaration':
        if (node.importKind !== 'type') addBinding(map, stmtPath.get('id'))
        break
      case 'VariableDeclaration':
        if (node.kind !== 'var') {
          stmtPath.get('declarations').each((declPath) => addPattern(map, declPath.get('id')))
        }
        break
      case 'FunctionDeclaration':
      case 'ClassDeclaration':
      case 'TSEnumDeclaration':
        if (node.id) addBinding(map, stmtPath.get('id'))
        break
      case 'TSDeclareFunction':
        if ((node.declare || ambient(stmtPath)) && node.id) addBinding(map, stmtPath.get('id'))
        break
      case 'TSModuleDeclaration':
        if (node.id?.type === 'Identifier' && isInstantiatedNamespace(node)) {
          addBinding(map, stmtPath.get('id'))
        }
        break
      default:
        break
    }
  }
  const collectVars = (map, stmtPath) => {
    const node = stmtPath?.value
    if (!node) return
    if (Array.isArray(node)) {
      stmtPath.each((item) => collectVars(map, item))
      return
    }
    switch (node.type) {
      case 'VariableDeclaration':
        if (node.kind === 'var') {
          stmtPath.get('declarations').each((declPath) => addPattern(map, declPath.get('id')))
        }
        break
      case 'ExportNamedDeclaration':
        if (node.declaration) collectVars(map, stmtPath.get('declaration'))
        break
      case 'BlockStatement':
      case 'LabeledStatement':
      case 'WhileStatement':
      case 'DoWhileStatement':
      case 'WithStatement':
        collectVars(map, stmtPath.get('body'))
        break
      case 'IfStatement':
        collectVars(map, stmtPath.get('consequent'))
        if (node.alternate) collectVars(map, stmtPath.get('alternate'))
        break
      case 'SwitchStatement':
        stmtPath.get('cases').each((casePath) => collectVars(map, casePath.get('consequent')))
        break
      case 'ForStatement':
        if (node.init?.type === 'VariableDeclaration') collectVars(map, stmtPath.get('init'))
        collectVars(map, stmtPath.get('body'))
        break
      case 'ForInStatement':
      case 'ForOfStatement':
        if (node.left?.type === 'VariableDeclaration') collectVars(map, stmtPath.get('left'))
        collectVars(map, stmtPath.get('body'))
        break
      case 'TryStatement':
        collectVars(map, stmtPath.get('block'))
        if (node.handler) collectVars(map, stmtPath.get('handler', 'body'))
        if (node.finalizer) collectVars(map, stmtPath.get('finalizer'))
        break
      default:
        break
    }
  }
  const isFunction = (node) =>
    /^(?:Arrow)?Function(?:Declaration|Expression)$|^(?:Object|Class(?:Private)?)Method$/u.test(
      node?.type
    )
  const regionCache = new Map()
  const typeCache = new Map()
  const exportedTypeCache = new Map()
  const paramCache = new Map()
  const exprNameCache = new Map()
  const sharedCache = new Map()
  const sharedTypeCache = new Map()
  const cached = (cache, key, build) => {
    let map = cache.get(key)
    if (!map) {
      map = new Map()
      build(map)
      cache.set(key, map)
    }
    return map
  }
  const collectTypeStmt = (set, node) => {
    if (!node) return
    switch (node.type) {
      case 'ExportNamedDeclaration':
        if (node.declaration) collectTypeStmt(set, node.declaration)
        break
      case 'TSTypeAliasDeclaration':
      case 'TSInterfaceDeclaration':
        if (node.id?.type === 'Identifier') set.add(node.id.name)
        break
      case 'TSModuleDeclaration':
        if (node.id?.type === 'Identifier' && !isInstantiatedNamespace(node)) {
          set.add(node.id.name)
        }
        break
      case 'ImportDeclaration':
        for (const spec of node.specifiers ?? []) {
          if ((node.importKind === 'type' || spec.importKind === 'type') && spec.local?.name) {
            set.add(spec.local.name)
          }
        }
        break
      case 'TSImportEqualsDeclaration':
        if (node.importKind === 'type' && node.id?.type === 'Identifier') set.add(node.id.name)
        break
      default:
        break
    }
  }
  // Type-only names declared directly in a region, used to tell when a namespace export list
  // (`export { T as FORMAT }`) refers to a local type rather than an outer value of the same name.
  const regionTypes = (at) => {
    const value = at.value
    if (
      value?.type !== 'Program' &&
      value?.type !== 'TSModuleBlock' &&
      value?.type !== 'BlockStatement'
    ) {
      return undefined
    }
    let set = typeCache.get(value)
    if (!set) {
      set = new Set()
      for (const stmt of value.body) collectTypeStmt(set, stmt)
      typeCache.set(value, set)
    }
    return set
  }
  // Bindings introduced directly by a region (block, module, static block, switch case list,
  // loop header, catch parameter), plus var declarations hoisted to a var-scope body.
  const regionBindings = (at) => {
    const value = at.value
    if (Array.isArray(value)) {
      if (at.name === 'cases' && at.parentPath?.value?.type === 'SwitchStatement') {
        return cached(regionCache, value, (map) => {
          at.each((casePath) =>
            casePath.get('consequent').each((stmtPath) => collectLexicalStmt(map, stmtPath))
          )
        })
      }
      return undefined
    }
    switch (value?.type) {
      case 'Program':
      case 'StaticBlock':
      case 'TSModuleBlock':
        return cached(regionCache, value, (map) => {
          const body = at.get('body')
          body.each((stmtPath) => collectLexicalStmt(map, stmtPath))
          collectVars(map, body)
        })
      case 'BlockStatement':
        return cached(regionCache, value, (map) => {
          const body = at.get('body')
          body.each((stmtPath) => collectLexicalStmt(map, stmtPath))
          if (at.name === 'body' && isFunction(at.parentPath?.value)) collectVars(map, body)
        })
      case 'ForStatement':
        return cached(regionCache, value, (map) => {
          if (value.init?.type === 'VariableDeclaration') {
            collectLexicalStmt(map, at.get('init'))
          }
        })
      case 'ForInStatement':
      case 'ForOfStatement':
        return cached(regionCache, value, (map) => {
          if (value.left?.type === 'VariableDeclaration') {
            collectLexicalStmt(map, at.get('left'))
          }
        })
      case 'CatchClause':
        return cached(regionCache, value, (map) => {
          if (value.param) addPattern(map, at.get('param'))
        })
      default:
        return undefined
    }
  }
  // The one declaration among those a region has of a name. A namespace that shares its name
  // with a function, class or enum adds to that value, before or after it, and declares no other.
  const soleDeclaration = (found) => {
    if (found.length === 1) return found[0]
    const [value, ...others] = found.filter((id) => id.parent.node.type !== 'TSModuleDeclaration')
    return others.length === 0 &&
      /^(?:Function|Class|TSEnum)Declaration$/u.test(value?.parent.node.type)
      ? value
      : undefined
  }
  const hasExportList = (block) =>
    block.body.some((stmt) => stmt.type === 'ExportNamedDeclaration' && !stmt.declaration)
  // What tells the namespace this path is in from others: the names from the outermost in, and
  // for one that its parent does not export, the part of the parent it is in. `declare global`
  // and string-named `declare module "..."` blocks do not merge with module-scoped namespaces.
  const namespaceOf = (at) => {
    const names = []
    for (let path = at; path; path = path.parent) {
      if (path.node.type !== 'TSModuleDeclaration') continue
      if (path.node.global || path.node.id?.type !== 'Identifier') return undefined
      names.unshift(path.node.id.name)
      if (
        path.parent.node.type === 'TSModuleBlock' &&
        (!ambient(path.parent) || hasExportList(path.parent.node))
      ) {
        names.unshift(path.parent.node.start)
      }
    }
    return names.length > 0 ? names.join('.') : undefined
  }
  // Type-only names a namespace block exports with its declarations (or implicitly in an ambient
  // block with no export list).
  const exportedTypes = (part) => {
    const block = part.node
    let types = exportedTypeCache.get(block)
    if (!types) {
      if (ambient(part) && !hasExportList(block)) {
        types = regionTypes(part) ?? new Set()
      } else {
        types = new Set()
        for (const stmt of block.body) {
          if (stmt.type === 'ExportNamedDeclaration') collectTypeStmt(types, stmt)
        }
      }
      exportedTypeCache.set(block, types)
    }
    return types
  }
  let moduleBlocks
  const allModuleBlocks = () => (moduleBlocks ??= root.find(j.TSModuleBlock).paths())
  // Type-only names exported across all parts of a namespace.
  const sharedTypes = (declaration) => {
    const namespace = namespaceOf(declaration)
    if (!namespace) return undefined
    let types = sharedTypeCache.get(namespace)
    if (!types) {
      types = new Set()
      for (const part of allModuleBlocks()) {
        if (namespaceOf(part) !== namespace) continue
        for (const name of exportedTypes(part)) types.add(name)
      }
      sharedTypeCache.set(namespace, types)
    }
    return types
  }
  // Whether `name` resolves to a type-only declaration before any outer value binding.
  const isTypeShadowed = (from, name) => {
    for (let at = from; at; at = at.parentPath) {
      if (at !== from && regionBindings(at)?.has(name)) return false
      if (
        at.parentPath?.value?.type === 'TSModuleDeclaration' &&
        at.parentPath !== from.parentPath
      ) {
        if (sharedNames(at.parentPath)?.has(name)) return false
        if (sharedTypes(at.parentPath)?.has(name)) return true
      }
      if (regionTypes(at)?.has(name)) return true
    }
    return false
  }
  const recordIds = (map, name, ids) => {
    if (ids.length === 0) return false
    const existing = map.get(name)
    if (!existing) {
      map.set(name, [...ids])
      return true
    }
    let added = false
    for (const id of ids) {
      if (!existing.includes(id)) {
        existing.push(id)
        added = true
      }
    }
    return added
  }
  const isDirectExport = (partNode, id, implicit) => {
    let statement = id
    while (statement.parent.node !== partNode) statement = statement.parent
    const { type, isExport } = statement.node
    return (
      type === 'ExportNamedDeclaration' ||
      (type === 'TSImportEqualsDeclaration' ? isExport : implicit)
    )
  }
  const collectSpecifier = (
    part,
    specPath,
    bindings,
    localTypes,
    localExportedTypes,
    names,
    deferred
  ) => {
    const spec = specPath.value
    if (spec.type !== 'ExportSpecifier' || spec.exportKind === 'type') return
    // The name can be in quotes: `export { template as "FORMAT" }`.
    const exportedName = specifierName(spec.exported)
    if (!exportedName) return
    const localName = spec.local.name
    const localIds = bindings.get(localName)
    if (localIds) {
      recordIds(names, exportedName, localIds)
      return
    }
    if (!localExportedTypes.has(localName) && localTypes?.has(localName)) return
    deferred.push({ part, specPath, localName, exportedName })
  }
  const collectPartExports = (part, declared, names, deferred) => {
    const bindings = regionBindings(part)
    const implicit = ambient(part) && !hasExportList(part.node)
    for (const [name, ids] of bindings) {
      const exported = ids.filter((id) => isDirectExport(part.node, id, implicit))
      recordIds(declared, name, exported)
      recordIds(names, name, exported)
    }
    const localTypes = regionTypes(part)
    const localExportedTypes = exportedTypes(part)
    part.get('body').each((stmtPath) => {
      const stmt = stmtPath.value
      if (
        stmt.type !== 'ExportNamedDeclaration' ||
        stmt.declaration ||
        stmt.exportKind === 'type'
      ) {
        return
      }
      stmtPath
        .get('specifiers')
        .each((specPath) =>
          collectSpecifier(
            part,
            specPath,
            bindings,
            localTypes,
            localExportedTypes,
            names,
            deferred
          )
        )
    })
  }
  const resolveBareSpecifier = (item, declared, namespaceTypes, names) => {
    const { part, specPath, localName, exportedName } = item
    const direct = declared.get(localName)
    if (direct) {
      recordIds(names, exportedName, direct)
      return
    }
    if (namespaceTypes?.has(localName) || isTypeShadowed(part, localName)) return
    const outer = lookup(part.parent.parentPath, localName)
    if (!outer) return
    recordIds(
      names,
      exportedName,
      outer.declared ? [outer.declared] : (outer.shared ?? [specPath.get('exported')])
    )
  }
  const propagateMergedTypes = (deferred, namespaceTypes, names) => {
    if (!namespaceTypes?.size) return
    let changed = true
    while (changed) {
      changed = false
      for (const { localName, exportedName } of deferred) {
        if (!namespaceTypes.has(localName)) continue
        const found = names.get(localName)
        if (found && recordIds(names, exportedName, found)) changed = true
      }
    }
  }
  // What the parts of a namespace declared more than once export, each to the others, by name.
  const sharedNames = (declaration) => {
    const namespace = namespaceOf(declaration)
    if (!namespace) return undefined
    return cached(sharedCache, namespace, (names) => {
      // Direct declarations vs published export-list aliases: a bare export-list source name
      // resolves against direct declarations and outer scopes (not another part's export-list
      // alias), while an exported type of the namespace merges with any published export of the
      // same name.
      const declared = new Map()
      const deferred = []
      for (const part of allModuleBlocks()) {
        if (namespaceOf(part) === namespace) collectPartExports(part, declared, names, deferred)
      }
      const namespaceTypes = sharedTypes(declaration)
      for (const item of deferred) {
        resolveBareSpecifier(item, declared, namespaceTypes, names)
      }
      propagateMergedTypes(deferred, namespaceTypes, names)
    })
  }
  // The declaration of a name that the code at this path sees, walking outward by lexical
  // region without ast-types Scope (which omits blocks, enums, static blocks and class names,
  // and crashes on parameterless catch). Returns undefined when unbound; a region with two
  // values of the name returns `{ declared: undefined }` so callers still know it is shadowed. So
  // does a name that another part of the namespace exports, with its declarations in `shared`:
  // which one it is, and what is done to it as `Editor.name`, is left to the reader.
  const lookup = (path, name) => {
    for (let prev = null, at = path; at; prev = at, at = at.parentPath) {
      const value = at.value
      if (isFunction(value)) {
        if (prev && (prev.name === 'body' || prev.name === 'params')) {
          const params = cached(paramCache, value, (map) => {
            at.get('params').each((paramPath) => addPattern(map, paramPath))
          })
          const found = params.get(name)
          if (found) {
            return { declared: found.length === 1 ? found[0] : undefined, isGlobal: false }
          }
          if (value.type === 'FunctionExpression' && value.id?.name === name) {
            const idPath = exprNameCache.get(value) ?? at.get('id')
            exprNameCache.set(value, idPath)
            return { declared: idPath, isGlobal: false }
          }
        }
        continue
      }
      if (value?.type === 'ClassExpression') {
        if (
          prev &&
          (prev.name === 'body' || prev.name === 'superClass') &&
          value.id?.name === name
        ) {
          const idPath = exprNameCache.get(value) ?? at.get('id')
          exprNameCache.set(value, idPath)
          return { declared: idPath, isGlobal: false }
        }
        continue
      }
      const found = regionBindings(at)?.get(name)
      if (found) {
        return { declared: soleDeclaration(found), isGlobal: value?.type === 'Program' }
      }
      const shared = value?.type === 'TSModuleDeclaration' ? sharedNames(at)?.get(name) : undefined
      if (shared) {
        return { declared: undefined, isGlobal: false, shared }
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
  // Whether a name at this path is this binding, or may be: one its namespace has elsewhere.
  const reaches = (path, target) => {
    const seen = lookup(path, target.node.name)
    return seen?.declared === target || Boolean(seen?.shared?.includes(target))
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
    if (writes.some((assignment) => reaches(assignment, target))) {
      return true
    }
    const deletes = root
      .find(j.UnaryExpression, {
        operator: 'delete',
        argument: { type: 'MemberExpression', object: { type: 'Identifier', name } },
      })
      .paths()
    return deletes.some((exprPath) => reaches(exprPath, target))
  }
  // Whether this binding is assigned to anywhere in the file, including destructuring.
  const assigned = (target, name) =>
    root
      .find(j.AssignmentExpression)
      .paths()
      .some((assignment) => {
        let hit = false
        walkPattern(assignment.get('left'), (idPath) => {
          if (idPath.value.name === name) hit = true
        })
        return hit && binding(assignment, name) === target
      })
  // Whether the name called at this path is the library's export, under any local name.
  const exported = (path, callee, name) => {
    const specifier = binding(path, callee.name)?.parent
    return (
      specifier?.node.type === 'ImportSpecifier' &&
      specifierName(specifier.node.imported) === name &&
      specifier.parent.node.source.value === library.source.value
    )
  }
  const isSerializerFactory = (callPath, callee) =>
    callee?.type === 'Identifier' &&
    (exported(callPath, callee, 'createMarkupSerializer') ||
      (Boolean(options.factoryInScope) &&
        !local('createMarkupSerializer') &&
        callee.name === factory &&
        !lookup(callPath, factory)))
  // A regex literal, new RegExp(...) or the library's makeTriggerRegex(...), and not a
  // function of the file's own that goes by one of those names.
  const pattern = ({ node, path }) =>
    Boolean(node?.regex) ||
    node?.type === 'RegExpLiteral' ||
    ((node?.type === 'NewExpression' || node?.type === 'CallExpression') &&
      node.callee.type === 'Identifier' &&
      (node.callee.name === 'RegExp'
        ? !lookup(path, 'RegExp')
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
    const { declared, isGlobal } =
      (transform.type === 'Identifier' && lookup(path, transform.name)) || {}
    const statement = declared && statementOf(declared)
    if (!statement || !isGlobal) {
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
      const margin = /^[\t ]*/u.exec(line)[0]
      if (source[at] === '\n') {
        edits.push([at + 1, at + 1, closed(at + 1, margin + declarations.join(eol + margin)) + eol])
      } else {
        const indent = eol + margin
        edits.push([at, at, closed(at, indent + declarations.join(indent))])
      }
    }
  }
  const declarations = Array.from(
    constants,
    ([template, name]) => 'const ' + name + ' = ' + factory + '(' + JSON.stringify(template) + ')'
  ).concat(placed.get(top) ?? [])
  if (declarations.length) {
    if (constants.size && !local('createMarkupSerializer') && !options.factoryInScope) {
      // The factory joins the names that the file already imports from the library, after
      // the last one: on a line of its own where that one has its own. Imports are hoisted,
      // so this also serves the declarations above an import that comes later in the file.
      const last = findLastValueImportSpecifier(imports, library.source.value)
      if (last) {
        const margin = /\n([\t ]*)$/u.exec(source.slice(0, last.start))
        edits.push([
          last.end,
          last.end,
          ',' + (margin ? eol + margin[1] : ' ') + 'createMarkupSerializer',
        ])
      } else {
        // An import with no braces, such as a namespace, gets a line of its own.
        declarations.unshift(
          'import { createMarkupSerializer } from ' + JSON.stringify(library.source.value)
        )
      }
    }
    if (above) {
      // The block takes the indentation of what it goes above.
      let margin = top
      while (source[margin - 1] === ' ' || source[margin - 1] === '\t') {
        margin -= 1
      }
      const indent = eol + source.slice(margin, top)
      edits.push([top, top, closed(top, declarations.join(indent)) + indent])
    } else if (source[top] === '\n') {
      edits.push([top + 1, top + 1, closed(top + 1, declarations.join(eol)) + eol + eol])
    } else {
      edits.push([top, top, eol + closed(top, declarations.join(eol)) + eol])
    }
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
