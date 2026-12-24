/**
 * The resolver of the Journey engine (ADR 0080), pure:
 *
 * - `conditionsTruth(predicates, facts, on)`: whether every predicate holds for the relationship
 *   (`yes`), one does not (`no`) or none fails but one reads a fact that is `unknown` (`unknown`).
 *   The predicates are the typed relationship predicates of `people-port`, so a criterion
 *   means the same thing as in an Audience; unlike `relationshipMatches`, an unknown fact is not a
 *   "no" here: the item it guards is included and flagged "applicability unresolved".
 * - `selectTemplate(candidates, facts, on)`: exactly one Organization template of the kind, the
 *   first in the Organization's order whose selection holds; the catch-all (an empty selection)
 *   always comes last. A selection that reads an unknown fact does not select its template.
 * - `composeItems(...)`: the Pack Block (always applied, never removable) plus the chosen
 *   template's items, each kept or left out by its conditions, with the Phases that hold items,
 *   dependencies and due rules on left-out items dropped, a due rule on a Reference Date the
 *   Journey lacks dropped, and a Journey Action nobody provides turned into a confirmation.
 *   Every item gets an explanation: why it is included, left out or unresolved.
 */
import type { Id } from '../../../kernel/ids';
import {
  type RelationshipFacts, type RelationshipPredicate, UNKNOWN, tenureBand,
} from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import type {
  Applicability, ItemOrigin, PackBlock, Phase, TemplateDefinition, TemplateItem,
} from './domain/model';

export type Truth = 'yes' | 'no' | 'unknown';

const among = <T>(value: T | null | typeof UNKNOWN, values: readonly T[]): Truth => {
  if (value === UNKNOWN) return 'unknown';
  return value !== null && values.includes(value) ? 'yes' : 'no';
};

const known = (holds: boolean): Truth => (holds ? 'yes' : 'no');

/** Whether one predicate holds for the facts of a relationship on `on`, or reads an unknown fact. */
export function predicateTruth(predicate: RelationshipPredicate, facts: RelationshipFacts | null, on: LocalDate): Truth {
  if (facts === null) return 'unknown';
  switch (predicate.kind) {
    case 'legal_entity':
      return known(predicate.values.includes(facts.legalEntityId));
    case 'establishment':
      return among(facts.establishmentId, predicate.values);
    case 'work_location':
      return among(facts.workLocationId, predicate.values);
    case 'unit':
      if (!predicate.descendants) return among(facts.unitId, predicate.values);
      if (facts.unitLine === UNKNOWN) return 'unknown';
      return known(facts.unitLine.some(unitId => predicate.values.includes(unitId)));
    case 'job':
      return among(facts.jobId, predicate.values);
    case 'relationship_kind':
      return known(predicate.values.includes(facts.kind));
    case 'worker_category':
      return among(facts.workerCategory, predicate.values);
    case 'work_arrangement':
      return among(facts.arrangement, predicate.values);
    case 'tenure':
      return known(predicate.values.includes(tenureBand(facts.serviceFrom, on)));
    case 'manages_people':
      return known(facts.managesPeople);
  }
}

/** The kinds of the predicates that fail and of those that read an unknown fact. */
export interface ConditionsAnswer {
  readonly truth: Truth;
  readonly failed: readonly RelationshipPredicate['kind'][];
  readonly unknown: readonly RelationshipPredicate['kind'][];
}

/** Whether every predicate holds (`yes`), one fails (`no`), or none fails and one is unknown. */
export function conditionsTruth(predicates: readonly RelationshipPredicate[], facts: RelationshipFacts | null, on: LocalDate): ConditionsAnswer {
  const failed: RelationshipPredicate['kind'][] = [];
  const unknown: RelationshipPredicate['kind'][] = [];
  for (const predicate of predicates) {
    const truth = predicateTruth(predicate, facts, on);
    if (truth === 'no') failed.push(predicate.kind);
    else if (truth === 'unknown') unknown.push(predicate.kind);
  }
  const truth: Truth = failed.length > 0 ? 'no' : unknown.length > 0 ? 'unknown' : 'yes';
  return { truth, failed, unknown };
}

/** A published template of the kind, as the selection reads it. */
export interface SelectionCandidate {
  readonly templateId: Id;
  readonly versionId: Id;
  readonly name: string;
  readonly selection: readonly RelationshipPredicate[];
  /** The shipped catch-all of the kind: always tried last. */
  readonly catchAll: boolean;
}

export type TemplateOutcome = 'selected' | 'not_matched' | 'unresolved' | 'not_tried';

export interface TemplateExplanation {
  readonly templateId: Id;
  readonly name: string;
  readonly outcome: TemplateOutcome;
  readonly failed: readonly RelationshipPredicate['kind'][];
  readonly unknown: readonly RelationshipPredicate['kind'][];
}

export interface Selected {
  readonly chosen: SelectionCandidate | null;
  readonly explanations: readonly TemplateExplanation[];
}

/**
 * The first template whose selection holds, in the order given with the catch-all last; every
 * template is explained (selected, not matched, unresolved, or not tried after the selected one).
 */
export function selectTemplate(candidates: readonly SelectionCandidate[], facts: RelationshipFacts | null, on: LocalDate): Selected {
  const ordered = [...candidates.filter(item => !item.catchAll), ...candidates.filter(item => item.catchAll)];
  let chosen: SelectionCandidate | null = null;
  const explanations = ordered.map((candidate): TemplateExplanation => {
    if (chosen) return { templateId: candidate.templateId, name: candidate.name, outcome: 'not_tried', failed: [], unknown: [] };
    const answer = conditionsTruth(candidate.selection, facts, on);
    if (answer.truth === 'yes') chosen = candidate;
    const outcome: TemplateOutcome = answer.truth === 'yes' ? 'selected' : answer.truth === 'no' ? 'not_matched' : 'unresolved';
    return { templateId: candidate.templateId, name: candidate.name, outcome, failed: answer.failed, unknown: answer.unknown };
  });
  return { chosen, explanations };
}

/** Why an item stands as it does. */
export type ItemReason
  = | 'pack_block'
    | 'template'
    | 'condition_failed'
    | 'condition_unknown'
    | 'reference_missing'
    | 'due_item_excluded'
    | 'dependency_excluded'
    | 'action_unsupported';

export interface ItemExplanation {
  readonly key: string;
  /** The item's title, so a left-out item can be named. */
  readonly title: string;
  readonly titleKey: string | null;
  readonly origin: Extract<ItemOrigin, 'pack' | 'template'>;
  readonly outcome: 'included' | 'excluded' | 'unresolved';
  readonly reasons: readonly ItemReason[];
  /** The predicate kinds that failed or read an unknown fact. */
  readonly predicates: readonly RelationshipPredicate['kind'][];
}

/** One item of a resolved run: what becomes a Task. */
export interface ResolvedItem extends TemplateItem {
  readonly origin: Extract<ItemOrigin, 'pack' | 'template'>;
  /** `any`: a template item; a Pack Block item is never waivable or only recorded as held outside. */
  readonly waiver: 'any' | 'never' | 'held_outside';
  readonly applicability: Applicability;
  /** `false` when its Journey Action has no provider in this installation: it completes by confirmation. */
  readonly actionSupported: boolean;
}

export interface Composed {
  readonly phases: readonly Phase[];
  readonly items: readonly ResolvedItem[];
  readonly explanations: readonly ItemExplanation[];
}

export interface ComposeInput {
  readonly block: PackBlock;
  readonly template: TemplateDefinition | null;
  readonly facts: RelationshipFacts | null;
  readonly on: LocalDate;
  /** The Reference Dates the Journey has; a due rule on another one is dropped. */
  readonly references: readonly string[];
  /** Whether a Journey Action key has a provider in this installation. */
  readonly provided: (action: string) => boolean;
}

interface Candidate {
  readonly item: TemplateItem;
  readonly origin: 'pack' | 'template';
  readonly waiver: ResolvedItem['waiver'];
}

/** The Pack Block and the template's items for one relationship on a date, each explained. */
export function composeItems(input: ComposeInput): Composed {
  const candidates: Candidate[] = [
    ...input.block.items.map((item): Candidate => ({ item, origin: 'pack', waiver: item.waiver })),
    ...(input.template?.items ?? []).map((item): Candidate => ({ item, origin: 'template', waiver: 'any' })),
  ];
  const answers = candidates.map(candidate => conditionsTruth(candidate.item.conditions, input.facts, input.on));
  const keptKeys = new Set(candidates.filter((_, index) => answers[index]!.truth !== 'no').map(candidate => candidate.item.key));
  const items: ResolvedItem[] = [];
  const explanations: ItemExplanation[] = [];
  candidates.forEach((candidate, index) => {
    const answer = answers[index]!;
    const origin = candidate.origin;
    const reasons: ItemReason[] = [origin === 'pack' ? 'pack_block' : 'template'];
    if (answer.truth === 'no') {
      explanations.push({ key: candidate.item.key, title: candidate.item.title, titleKey: candidate.item.titleKey ?? null, origin, outcome: 'excluded', reasons: [...reasons, 'condition_failed'], predicates: answer.failed });
      return;
    }
    if (answer.truth === 'unknown') reasons.push('condition_unknown');
    const dependsOn = candidate.item.dependsOn.filter(key => keptKeys.has(key));
    if (dependsOn.length < candidate.item.dependsOn.length) reasons.push('dependency_excluded');
    let due = candidate.item.due;
    if (due?.kind === 'after_item' && !keptKeys.has(due.item)) {
      due = null;
      reasons.push('due_item_excluded');
    }
    else if (due?.kind === 'reference' && !input.references.includes(due.reference)) {
      due = null;
      reasons.push('reference_missing');
    }
    const completion = candidate.item.completion;
    const actionSupported = completion.kind !== 'action' || input.provided(completion.action);
    if (!actionSupported) reasons.push('action_unsupported');
    const applicability: Applicability = answer.truth === 'unknown' ? 'unresolved' : 'included';
    items.push({ ...candidate.item, dependsOn, due, origin, waiver: candidate.waiver, applicability, actionSupported });
    explanations.push({ key: candidate.item.key, title: candidate.item.title, titleKey: candidate.item.titleKey ?? null, origin, outcome: applicability, reasons, predicates: answer.unknown });
  });
  const used = new Set(items.map(item => item.phase));
  const templatePhases = input.template?.phases ?? [];
  const phases = [
    ...templatePhases,
    ...input.block.phases.filter(phase => !templatePhases.some(own => own.key === phase.key)),
  ].filter(phase => used.has(phase.key));
  return { phases, items, explanations };
}
