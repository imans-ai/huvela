/**
 * The pure part of the Audience picker and summary: the draft an author edits, the definition the
 * routes take, and how a summary or a preview reads. No Nuxt or Vue runtime import; tested under
 * `test/client/audience.test.ts`. The shapes mirror `server/kernel/audience` (client code imports no
 * server code).
 */

/** The closed criteria, in the order the picker offers them. */
export const CRITERION_KINDS = [
  'legal_entity', 'establishment', 'work_location', 'unit', 'job', 'relationship_kind', 'worker_category', 'work_arrangement', 'tenure', 'manages_people',
] as const;
export type CriterionKind = (typeof CRITERION_KINDS)[number];

export const RELATIONSHIP_KINDS = ['employee', 'intern', 'officer', 'contractor', 'external_worker'] as const;
export const WORK_ARRANGEMENTS = ['on_site', 'hybrid', 'remote'] as const;
export const TENURE_BANDS = ['under_3_months', 'months_3_to_12', 'years_1_to_3', 'years_3_to_5', 'over_5_years'] as const;
export const PREVIEW_DIMENSIONS = ['legal_entity', 'establishment', 'unit'] as const;
export type PreviewDimension = (typeof PREVIEW_DIMENSIONS)[number];

/** Where a criterion's values come from in the picker. */
export type ValueSource = 'legal_entity' | 'establishment' | 'work_location' | 'unit' | 'job' | 'fixed' | 'codes' | 'none';

/** One criterion as the server stores it. */
export type Criterion
  = | { readonly kind: Exclude<CriterionKind, 'unit' | 'manages_people'>; readonly values: readonly string[] }
    | { readonly kind: 'unit'; readonly values: readonly string[]; readonly descendants: boolean }
    | { readonly kind: 'manages_people' };

/** A definition as the routes take it. */
export interface AudienceDefinition {
  readonly groups: readonly (readonly Criterion[])[];
  readonly persons: readonly string[];
  readonly exclusions: { readonly groups: readonly (readonly Criterion[])[]; readonly persons: readonly string[] };
}

/** A listed or excluded Person; `name` is `null` outside the viewer's cover. */
export interface AudiencePerson {
  readonly personId: string;
  readonly name: string | null;
}

/** `GET /api/huvela/ui/audience/versions/[id]`. */
export interface AudienceDescription {
  readonly audienceId: string;
  readonly version: string;
  readonly number: number;
  readonly name: string | null;
  readonly superseded: boolean;
  readonly groups: readonly (readonly Criterion[])[];
  readonly persons: readonly AudiencePerson[];
  readonly exclusions: { readonly groups: readonly (readonly Criterion[])[]; readonly persons: readonly AudiencePerson[] };
  readonly hash: string;
}

/** `POST /api/huvela/ui/audience/preview`. */
export interface AudiencePreview {
  readonly on: string;
  readonly total: number;
  readonly by: PreviewDimension | null;
  readonly cells: readonly { readonly key: string; readonly count: number | null; readonly hidden: 'fewer_than_minimum' | 'complementary' | null }[];
  readonly minimum: number;
  readonly names: readonly AudiencePerson[];
  readonly moreNames: number;
  readonly outsideCover: number;
}

/** `GET /api/huvela/ui/audience/named`. */
export interface NamedAudience {
  readonly id: string;
  readonly name: string;
  readonly latestVersion: string;
  readonly latestNumber: number;
  readonly archivedAt: string | null;
  readonly version: number;
}

/** One criterion while it is edited: every field present, values possibly empty. */
export interface DraftCriterion {
  kind: CriterionKind;
  values: string[];
  descendants: boolean;
}

/** What the picker edits. Persons keep their names for display. */
export interface AudienceDraft {
  groups: DraftCriterion[][];
  persons: AudiencePerson[];
  exclusions: { groups: DraftCriterion[][]; persons: AudiencePerson[] };
}

export function valueSource(kind: CriterionKind): ValueSource {
  switch (kind) {
    case 'legal_entity':
    case 'establishment':
    case 'work_location':
    case 'unit':
    case 'job':
      return kind;
    case 'relationship_kind':
    case 'work_arrangement':
    case 'tenure':
      return 'fixed';
    case 'worker_category':
      return 'codes';
    case 'manages_people':
      return 'none';
  }
}

/** The fixed values of a criterion that has them (their labels are copy keys of this module). */
export function fixedValues(kind: CriterionKind): readonly string[] {
  if (kind === 'relationship_kind') return RELATIONSHIP_KINDS;
  if (kind === 'work_arrangement') return WORK_ARRANGEMENTS;
  if (kind === 'tenure') return TENURE_BANDS;
  return [];
}

export const newCriterion = (kind: CriterionKind = 'legal_entity'): DraftCriterion => ({ kind, values: [], descendants: true });

export const emptyDraft = (): AudienceDraft => ({ groups: [[newCriterion()]], persons: [], exclusions: { groups: [], persons: [] } });

/** Whether a criterion says something: a value chosen, or no value needed. */
export const criterionComplete = (criterion: DraftCriterion): boolean => valueSource(criterion.kind) === 'none' || criterion.values.length > 0;

export function toCriterion(criterion: DraftCriterion): Criterion {
  if (criterion.kind === 'manages_people') return { kind: 'manages_people' };
  if (criterion.kind === 'unit') return { kind: 'unit', values: [...criterion.values], descendants: criterion.descendants };
  return { kind: criterion.kind, values: [...criterion.values] };
}

/** Groups with their incomplete criteria left out; a group left empty by that is dropped too, never read as "everyone". */
function groupsOf(groups: readonly DraftCriterion[][]): Criterion[][] {
  return groups.flatMap((group) => {
    const complete = group.filter(criterionComplete);
    if (group.length > 0 && complete.length === 0) return [];
    return [complete.map(toCriterion)];
  });
}

/** The definition the routes take, from a draft. */
export function definitionOf(draft: AudienceDraft): AudienceDefinition {
  return {
    groups: groupsOf(draft.groups),
    persons: draft.persons.map(person => person.personId),
    exclusions: { groups: groupsOf(draft.exclusions.groups), persons: draft.exclusions.persons.map(person => person.personId) },
  };
}

/** Whether a draft addresses anybody yet (what the server refuses as an empty Audience). */
export function draftAddressesAnyone(draft: AudienceDraft): boolean {
  const definition = definitionOf(draft);
  return definition.groups.length > 0 || definition.persons.length > 0;
}

export function toDraft(criterion: Criterion): DraftCriterion {
  if (criterion.kind === 'manages_people') return newCriterion('manages_people');
  return { kind: criterion.kind, values: [...criterion.values], descendants: criterion.kind === 'unit' ? criterion.descendants : true };
}

/** A draft to edit from a stored version (to start from a Named Audience). */
export function draftOf(description: AudienceDescription): AudienceDraft {
  return {
    groups: description.groups.map(group => group.map(toDraft)),
    persons: [...description.persons],
    exclusions: { groups: description.exclusions.groups.map(group => group.map(toDraft)), persons: [...description.exclusions.persons] },
  };
}

/** Labels of the picker's options, by source and id. */
export type OptionLabels = Readonly<Partial<Record<ValueSource, ReadonlyMap<string, string>>>>;

/**
 * The words of one criterion for a summary: its kind's label and its values' labels, with an id the
 * viewer has no label for shown as `unknownLabel`.
 */
export function criterionText(
  criterion: Criterion,
  options: { labels: OptionLabels; t: (key: string) => string; unknownLabel: string },
): { kind: string; values: string[] } {
  const kind = options.t(`huvela.audience.criteria.${criterion.kind}`);
  if (criterion.kind === 'manages_people') return { kind, values: [] };
  const source = valueSource(criterion.kind);
  const values = criterion.values.map((value) => {
    if (source === 'fixed') return options.t(`huvela.audience.values.${criterion.kind}.${value}`);
    if (source === 'codes') return value;
    return options.labels[source]?.get(value) ?? options.unknownLabel;
  });
  return { kind, values };
}

/** A preview's cells with their labels, by label; a hidden cell keeps its place and has no number. */
export function previewRows(
  preview: AudiencePreview,
  options: { labels: OptionLabels; unknownLabel: string; locale: string },
): { key: string; label: string; count: number | null; hidden: 'fewer_than_minimum' | 'complementary' | null }[] {
  const source: ValueSource | null = preview.by;
  return preview.cells
    .map(cell => ({ ...cell, label: cell.key === 'unknown' || !source ? options.unknownLabel : options.labels[source]?.get(cell.key) ?? options.unknownLabel }))
    .sort((a, b) => a.label.localeCompare(b.label, options.locale));
}
