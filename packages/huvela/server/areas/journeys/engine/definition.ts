/**
 * The rules a Journey Template's draft must meet to be published, pure:
 * `definitionProblems(definition, { kind, actions })` lists every problem with the path of the
 * field it is about; an empty list means the draft may be published.
 *
 * - Phases: at least one, unique snake_case keys, a title each.
 * - Items: at least one, unique snake_case keys outside the Pack Block's `pack_` prefix, a title,
 *   a known Phase, a valid owner (a Journey Role name, a line-manager level from 1 to 5, a profile),
 *   a due rule on a Reference Date of the kind or on another item, with a whole offset, known
 *   dependencies without a circle, conditions of the closed predicate vocabulary.
 * - Completion: a Journey Action key in the catalogue (a key outside it is refused at publication),
 *   whose class matches (a statutory action is a Statutory Item), a document type when a document
 *   completes it.
 * - No Operational Item holds a Statutory one back: a Statutory Item never depends on an
 *   Operational one, nor counts its due day from one (ADR 0083).
 *
 * The selection is checked the same way: predicates of the closed vocabulary only.
 */
import { relationshipPredicatesSchema } from '../../../kernel/people-port';
import {
  type ItemOwner, ITEM_CLASSES, ITEM_KEY, type JourneyKind, MAX_ITEMS, MAX_OFFSET, MAX_PHASES, PACK_PREFIX, REFERENCE_DATES, ROLE_NAME,
  type TemplateDefinition, type TemplateItem,
} from './domain/model';

export interface DefinitionProblem {
  readonly rule: string;
  readonly path: readonly (string | number)[];
}

/** What the catalogue says of an action key: unknown, or known with its class. */
export type ActionLookup = (key: string) => { readonly statutory: boolean } | null;

const MAX_LEVEL = 5;

function ownerProblems(owner: ItemOwner, path: readonly (string | number)[]): DefinitionProblem[] {
  switch (owner.kind) {
    case 'role':
      return ROLE_NAME.test(owner.role) ? [] : [{ rule: 'owner_role', path: [...path, 'role'] }];
    case 'line_manager':
      return Number.isInteger(owner.level) && owner.level >= 1 && owner.level <= MAX_LEVEL ? [] : [{ rule: 'owner_level', path: [...path, 'level'] }];
    case 'profile_holders':
      return owner.profile.trim() ? [] : [{ rule: 'owner_profile', path: [...path, 'profile'] }];
    case 'unit_head':
      return [];
  }
}

const wholeOffset = (offset: number) => Number.isInteger(offset) && offset >= 0 && offset <= MAX_OFFSET;

function dueProblems(item: TemplateItem, kind: JourneyKind, keys: ReadonlySet<string>, path: readonly (string | number)[]): DefinitionProblem[] {
  const due = item.due;
  if (!due) return [];
  const at = [...path, 'due'];
  if (!wholeOffset(due.offset)) return [{ rule: 'due_offset', path: [...at, 'offset'] }];
  if (due.kind === 'reference') {
    return REFERENCE_DATES[kind].includes(due.reference) ? [] : [{ rule: 'due_reference', path: [...at, 'reference'] }];
  }
  if (due.item === item.key) return [{ rule: 'due_after_itself', path: [...at, 'item'] }];
  return keys.has(due.item) ? [] : [{ rule: 'due_unknown_item', path: [...at, 'item'] }];
}

/** The keys each item waits for or counts its due day from. */
function edgesOf(item: TemplateItem): string[] {
  return [...item.dependsOn, ...(item.due?.kind === 'after_item' ? [item.due.item] : [])];
}

/** Whether the items wait for each other in a circle. */
export function hasCycle(items: readonly TemplateItem[]): boolean {
  const byKey = new Map(items.map(item => [item.key, item]));
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (key: string): boolean => {
    const seen = state.get(key);
    if (seen === 'done') return false;
    if (seen === 'visiting') return true;
    state.set(key, 'visiting');
    for (const next of edgesOf(byKey.get(key)!)) {
      if (byKey.has(next) && visit(next)) return true;
    }
    state.set(key, 'done');
    return false;
  };
  return items.some(item => visit(item.key));
}

function completionProblems(item: TemplateItem, actions: ActionLookup, path: readonly (string | number)[]): DefinitionProblem[] {
  const completion = item.completion;
  const at = [...path, 'completion'];
  if (completion.kind === 'document') return completion.documentType.trim() ? [] : [{ rule: 'completion_document_type', path: [...at, 'documentType'] }];
  if (completion.kind !== 'action') return [];
  const known = actions(completion.action);
  if (!known) return [{ rule: 'action_unknown', path: [...at, 'action'] }];
  return known.statutory && item.class !== 'statutory' ? [{ rule: 'action_statutory', path: [...path, 'class'] }] : [];
}

/** The problems that keep a selection from being published. */
export function selectionProblems(selection: unknown): DefinitionProblem[] {
  const parsed = relationshipPredicatesSchema.safeParse(selection);
  return parsed.success ? [] : parsed.error.issues.map(issue => ({ rule: 'selection', path: ['selection', ...issue.path.map(part => (typeof part === 'number' ? part : String(part)))] }));
}

/** Every problem that keeps a draft definition of `kind` from being published. */
export function definitionProblems(definition: TemplateDefinition, options: { readonly kind: JourneyKind; readonly actions: ActionLookup }): DefinitionProblem[] {
  const problems: DefinitionProblem[] = [];
  const { phases, items } = definition;
  if (phases.length === 0) problems.push({ rule: 'phases_required', path: ['phases'] });
  if (phases.length > MAX_PHASES) problems.push({ rule: 'too_many_phases', path: ['phases'] });
  const phaseKeys = new Set<string>();
  phases.forEach((phase, index) => {
    if (!ITEM_KEY.test(phase.key)) problems.push({ rule: 'phase_key', path: ['phases', index, 'key'] });
    else if (phaseKeys.has(phase.key)) problems.push({ rule: 'phase_duplicate_key', path: ['phases', index, 'key'] });
    phaseKeys.add(phase.key);
    if (!phase.title.trim() && !phase.titleKey) problems.push({ rule: 'phase_title', path: ['phases', index, 'title'] });
  });
  if (items.length === 0) problems.push({ rule: 'items_required', path: ['items'] });
  if (items.length > MAX_ITEMS) problems.push({ rule: 'too_many_items', path: ['items'] });
  const keys = new Set<string>();
  items.forEach((item, index) => {
    const path = ['items', index];
    if (!ITEM_KEY.test(item.key) || item.key.startsWith(PACK_PREFIX)) problems.push({ rule: 'item_key', path: [...path, 'key'] });
    else if (keys.has(item.key)) problems.push({ rule: 'item_duplicate_key', path: [...path, 'key'] });
    keys.add(item.key);
  });
  const byKey = new Map(items.map(item => [item.key, item]));
  items.forEach((item, index) => {
    const path = ['items', index];
    if (!item.title.trim() && !item.titleKey) problems.push({ rule: 'item_title', path: [...path, 'title'] });
    if (!phaseKeys.has(item.phase)) problems.push({ rule: 'item_phase', path: [...path, 'phase'] });
    if (!(ITEM_CLASSES as readonly string[]).includes(item.class)) problems.push({ rule: 'item_class', path: [...path, 'class'] });
    problems.push(...ownerProblems(item.owner, [...path, 'owner']));
    problems.push(...dueProblems(item, options.kind, keys, path));
    item.dependsOn.forEach((dependency, at) => {
      if (dependency === item.key) problems.push({ rule: 'depends_on_itself', path: [...path, 'dependsOn', at] });
      else if (!keys.has(dependency)) problems.push({ rule: 'unknown_dependency', path: [...path, 'dependsOn', at] });
    });
    if (!relationshipPredicatesSchema.safeParse(item.conditions).success) problems.push({ rule: 'item_conditions', path: [...path, 'conditions'] });
    problems.push(...completionProblems(item, options.actions, path));
    if (item.class === 'statutory' && edgesOf(item).some(key => byKey.get(key)?.class === 'operational')) {
      problems.push({ rule: 'statutory_waits_on_operational', path: [...path, 'dependsOn'] });
    }
  });
  if (problems.length === 0 && hasCycle(items)) problems.push({ rule: 'circular_dependency', path: ['items'] });
  return problems;
}
