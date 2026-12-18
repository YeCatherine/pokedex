import {
  ASTVisitor,
  DocumentNode,
  FieldNode,
  FragmentDefinitionNode,
  getNamedType,
  GraphQLError,
  GraphQLObjectType,
  isObjectType,
  GraphQLSchema,
  Kind,
  OperationDefinitionNode,
  SelectionSetNode,
  ValidationContext
} from 'graphql';

/** Most root fields one operation may select; aliases would otherwise fan out upstream reads. */
export const MAX_ROOT_FIELDS = 5;

const countFields = (set: SelectionSetNode, context: ValidationContext, seen: Set<string>): number =>
  set.selections.reduce((total, selection) => {
    if (selection.kind === 'Field') return total + 1;
    if (selection.kind === 'InlineFragment') return total + countFields(selection.selectionSet, context, seen);
    const name = selection.name.value;
    const fragment = context.getFragment(name);
    if (!fragment || seen.has(name)) return total;
    return total + countFields(fragment.selectionSet, context, new Set(seen).add(name));
  }, 0);

/** Validation rule: reject operations with more than MAX_ROOT_FIELDS root fields. */
export const maxRootFields = (context: ValidationContext): ASTVisitor => ({
  OperationDefinition(node) {
    const count = countFields(node.selectionSet, context, new Set());
    if (count > MAX_ROOT_FIELDS) {
      context.reportError(
        new GraphQLError(`Select at most ${MAX_ROOT_FIELDS} root fields per operation (got ${count})`, { nodes: [node] })
      );
    }
  }
});

/** Deepest field nesting allowed (the schema needs 7; introspection types nest without end). */
export const MAX_DEPTH = 10;

/**
 * Most upstream reads one operation may cause in the worst case: one full
 * catalog page with each node's Pokémon and its species (1 + 100 + 100).
 */
export const MAX_UPSTREAM_READS = 201;

/** Fields that each cost one upstream read per resolved parent. */
const READS = new Set(['Query.species', 'Query.pokemon', 'Query.pokemons', 'Query.search', 'Species.pokemon', 'Pokemon.species']);
/** Mirrors MAX_NAMES in resolvers.ts. */
const MAX_NAMES = 50;
const DEFAULT_PAGE = 20;
const MAX_PAGE = 100;

type Selections = SelectionSetNode['selections'];

/** Validation rule: reject operations nested deeper than MAX_DEPTH. */
export const maxDepth = (context: ValidationContext): ASTVisitor => {
  const depthOf = (selections: Selections, seen: Set<string>): number =>
    selections.reduce((deepest, selection) => {
      if (selection.kind === 'Field') {
        return Math.max(deepest, 1 + (selection.selectionSet ? depthOf(selection.selectionSet.selections, seen) : 0));
      }
      if (selection.kind === 'InlineFragment') return Math.max(deepest, depthOf(selection.selectionSet.selections, seen));
      const fragment = context.getFragment(selection.name.value);
      if (!fragment || seen.has(fragment.name.value)) return deepest;
      return Math.max(deepest, depthOf(fragment.selectionSet.selections, new Set(seen).add(fragment.name.value)));
    }, 0);
  return {
    OperationDefinition(node) {
      const depth = depthOf(node.selectionSet.selections, new Set());
      if (depth > MAX_DEPTH) {
        context.reportError(new GraphQLError(`Query is nested ${depth} levels deep; the limit is ${MAX_DEPTH}`, { nodes: [node] }));
      }
    }
  };
};

type FragmentLookup = (name: string) => FragmentDefinitionNode | undefined | null;

const pageSize = (field: FieldNode): number => {
  const arg = field.arguments?.find((a) => a.name.value === 'first');
  if (!arg) return DEFAULT_PAGE;
  return arg.value.kind === Kind.INT ? Math.min(Number(arg.value.value), MAX_PAGE) : MAX_PAGE;
};

/** Names in a literal list; a list passed as a variable counts as the maximum. */
const nameCount = (field: FieldNode): number => {
  const arg = field.arguments?.find((a) => a.name.value === 'names');
  return arg?.value.kind === Kind.LIST ? Math.min(arg.value.values.length, MAX_NAMES) : MAX_NAMES;
};

const cost = (
  selections: Selections,
  parent: GraphQLObjectType,
  multiplier: number,
  seen: Set<string>,
  fragment: FragmentLookup
): number =>
  selections.reduce((total, selection) => {
    if (selection.kind === 'InlineFragment') {
      return total + cost(selection.selectionSet.selections, parent, multiplier, seen, fragment);
    }
    if (selection.kind === 'FragmentSpread') {
      const definition = fragment(selection.name.value);
      if (!definition || seen.has(definition.name.value)) return total;
      return total + cost(definition.selectionSet.selections, parent, multiplier, new Set(seen).add(definition.name.value), fragment);
    }
    const definition = parent.getFields()[selection.name.value];
    if (!definition) return total;
    const coordinate = `${parent.name}.${selection.name.value}`;
    const fanOut = coordinate === 'Query.pokemons' ? nameCount(selection) : 1;
    const own = READS.has(coordinate) ? multiplier * fanOut : 0;
    const type = getNamedType(definition.type);
    if (!selection.selectionSet || !isObjectType(type)) return total + own;
    const inner = coordinate === 'Query.species' ? multiplier * pageSize(selection) : multiplier * fanOut;
    return total + own + cost(selection.selectionSet.selections, type, inner, seen, fragment);
  }, 0);

/** Worst-case upstream reads of one operation (see maxUpstreamReads). */
export const operationReads = (schema: GraphQLSchema, node: OperationDefinitionNode, fragment: FragmentLookup): number => {
  const root = schema.getRootType(node.operation);
  return root ? cost(node.selectionSet.selections, root, 1, new Set(), fragment) : 0;
};

/**
 * Worst-case upstream reads of the operation a request runs: the named one,
 * or the only one. This is what the per-client read budget is charged.
 */
export const estimateUpstreamReads = (schema: GraphQLSchema, document: DocumentNode, operationName?: string): number => {
  const fragments = new Map<string, FragmentDefinitionNode>();
  const operations: OperationDefinitionNode[] = [];
  for (const definition of document.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) fragments.set(definition.name.value, definition);
    if (definition.kind === Kind.OPERATION_DEFINITION) operations.push(definition);
  }
  const chosen = operationName ? operations.filter((o) => o.name?.value === operationName) : operations;
  return chosen.reduce((most, node) => Math.max(most, operationReads(schema, node, (name) => fragments.get(name))), 0);
};

/**
 * Validation rule: estimate the upstream reads an operation can cause and
 * reject it above MAX_UPSTREAM_READS. `species(first)` multiplies what is
 * selected under it by its page size, and `pokemons(names)` by the number
 * of names. A size or list given as a variable counts as the maximum,
 * since validation runs before variables are known.
 */
export const maxUpstreamReads = (context: ValidationContext): ASTVisitor => ({
  OperationDefinition(node) {
    const reads = operationReads(context.getSchema(), node, (name) => context.getFragment(name));
    if (reads > MAX_UPSTREAM_READS) {
      context.reportError(
        new GraphQLError(`Query could cause up to ${reads} upstream reads; the limit is ${MAX_UPSTREAM_READS}`, { nodes: [node] })
      );
    }
  }
});
