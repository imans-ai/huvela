/**
 * The Review Template definition (ADR 0100) and the forms generated from it: pure functions, no
 * database.
 *
 * A definition has sections of one Instrument each, the Relations in use and, per section, which
 * Relation answers it and with what weight (the matrix). The instruments are `questions`,
 * `competencies`, `overall`, `potential` and `goals`; the Relations are `self`, `manager` and the
 * anonymous ones.
 *
 * - `parseDefinition` checks the shape (a draft may be incomplete); `publicationProblems` lists what
 *   keeps a draft from being published (one `overall` at most, a Rating Scale exactly when there is
 *   one, every section answered by a Relation in use, a comment threshold on the scale).
 * - `buildForm` makes the form of one Relation for one review: the items of the sections it
 *   answers, the competencies of the reviewee's pinned profile as one item each, the scale points
 *   with their anchor texts, "not applicable" where allowed and a comment item required at or below
 *   a point. It returns the questionnaire definition published under the key
 *   `performance.form_<hash of the canonical item set>`, so the same shape is one version.
 */
import { z } from 'zod';
import type { LocalizedText } from '../common';
import type { GoalSnapshot } from './goals';

export const ANONYMOUS_RELATIONS = ['peer', 'report', 'other'] as const;
export type AnonymousRelation = (typeof ANONYMOUS_RELATIONS)[number];
export const RELATIONS = ['self', 'manager', ...ANONYMOUS_RELATIONS] as const;
export type Relation = (typeof RELATIONS)[number];
export const isAnonymousRelation = (relation: Relation): relation is AnonymousRelation => relation !== 'self' && relation !== 'manager';

export const INSTRUMENTS = ['questions', 'competencies', 'overall', 'potential', 'goals'] as const;
export type Instrument = (typeof INSTRUMENTS)[number];

export const RELEASE_MODES = ['manager_within_window', 'all_at_once'] as const;
export type ReleaseMode = (typeof RELEASE_MODES)[number];

export const ITEM_KINDS = ['rating', 'comment'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** The least share of a section's item weight a Relation must answer to count, in percent. */
export const DEFAULT_MIN_COVERAGE = 50;

const MAX_POINTS = 7;
const MAX_SECTIONS = 20;
const MAX_ITEMS = 40;

/** Section and item codes: snake_case without a double underscore, which joins them in form item ids. */
const code = z.string().regex(/^[a-z](?:[a-z0-9]|_(?!_))*$/, 'A code is snake_case').max(40);
const text = z.record(z.string().regex(/^[a-z]{2}(-[a-z]{2})?$/), z.string().trim().min(1).max(2000))
  .refine(value => Object.keys(value).length > 0, 'A text has at least one locale');
const weight = z.number().int().min(0).max(100);

const answeredBy = z.object({ self: weight.optional(), manager: weight.optional(), peer: weight.optional(), report: weight.optional(), other: weight.optional() }).strict();

const point = z.object({ label: text, anchor: text.optional() }).strict();

const questionItem = z.object({
  id: code,
  kind: z.enum(ITEM_KINDS),
  text,
  help: text.optional(),
  /** The item's weight inside its section; default 1. */
  weight: z.number().int().min(1).max(100).optional(),
  allowNotApplicable: z.boolean().optional(),
  /** A comment is asked for when the answer is at or below this point. */
  commentAtOrBelow: z.number().int().min(1).optional(),
  /** Comments only: whether an answer is required; default false. Ratings are always required. */
  required: z.boolean().optional(),
}).strict();

const sectionBase = {
  id: code,
  title: text,
  description: text.optional(),
};

const questionsSection = z.object({
  ...sectionBase,
  instrument: z.literal('questions'),
  weight,
  /** Whether its ratings count towards the Computed Value; commentary-only otherwise. */
  computable: z.boolean(),
  minCoverage: z.number().int().min(DEFAULT_MIN_COVERAGE).max(100).optional(),
  answeredBy,
  scale: z.object({ points: z.array(point).min(2).max(MAX_POINTS) }).strict(),
  items: z.array(questionItem).min(1).max(MAX_ITEMS),
}).strict();

const competenciesSection = z.object({
  ...sectionBase,
  instrument: z.literal('competencies'),
  weight,
  minCoverage: z.number().int().min(DEFAULT_MIN_COVERAGE).max(100).optional(),
  answeredBy,
  allowNotApplicable: z.boolean().optional(),
  commentAtOrBelow: z.number().int().min(1).optional(),
}).strict();

const overallSection = z.object({ ...sectionBase, instrument: z.literal('overall') }).strict();

const goalsSection = z.object({
  ...sectionBase,
  instrument: z.literal('goals'),
  weight,
  scoring: z.enum(['rated', 'attainment']).optional(),
  cap: z.number().min(1).max(1.5).optional(),
  answeredBy: z.object({ self: weight.optional(), manager: weight.optional() }).strict().optional(),
  scale: z.object({ points: z.array(point).min(2).max(MAX_POINTS) }).strict().optional(),
}).strict();

const potentialSection = z.object({
  ...sectionBase,
  instrument: z.literal('potential'),
  items: z.array(z.object({ id: code, text }).strict()).min(1).max(MAX_ITEMS),
}).strict();

const section = z.discriminatedUnion('instrument', [questionsSection, competenciesSection, overallSection, potentialSection, goalsSection]);

export const templateDefinitionSchema = z.object({
  relations: z.array(z.enum(RELATIONS)).min(1).max(RELATIONS.length),
  sections: z.array(section).min(1).max(MAX_SECTIONS),
  releaseMode: z.enum(RELEASE_MODES),
  /** Whether the Conclusion needs the approval of the Reviewing Manager's manager. */
  conclusionApproval: z.boolean(),
  contestWindowDays: z.number().int().min(5).max(30).optional(),
  /** The Rating Scale version the overall rating is chosen from; none for a development-only template. */
  ratingScaleId: z.string().uuid().nullable(),
  potentialScaleId: z.string().uuid().optional(),
  matrixId: z.string().uuid().optional(),
  calibration: z.enum(['optional', 'required']).optional(),
  minGroupSize: z.number().int().min(3).max(1000).optional(),
  commentsToReviewee: z.enum(['verbatim', 'manager_summary']).optional(),
  peerMinimum: z.number().int().min(0).max(8).optional(),
  peerMaximum: z.number().int().min(1).max(50).optional(),
  otherMaximum: z.number().int().min(0).max(50).optional(),
  reportTenureDays: z.number().int().min(0).max(365).optional(),
}).strict();

export type TemplateDefinition = z.infer<typeof templateDefinitionSchema>;
export type SectionDefinition = TemplateDefinition['sections'][number];
export type QuestionsSection = Extract<SectionDefinition, { instrument: 'questions' }>;
export type CompetenciesSection = Extract<SectionDefinition, { instrument: 'competencies' }>;
export type GoalsSection = Extract<SectionDefinition, { instrument: 'goals' }>;
export type RatedSection = QuestionsSection | CompetenciesSection | GoalsSection;

export interface DefinitionIssue {
  readonly path: readonly (string | number)[];
  readonly message: string;
}

/** The definition, or the issues of its shape. */
export function parseDefinition(input: unknown): { ok: true; definition: TemplateDefinition } | { ok: false; issues: DefinitionIssue[] } {
  const parsed = templateDefinitionSchema.safeParse(input);
  if (parsed.success) return { ok: true, definition: parsed.data };
  return { ok: false, issues: parsed.error.issues.map(issue => ({ path: issue.path.map(part => (typeof part === 'symbol' ? String(part) : part)), message: issue.message })) };
}

export const isRated = (entry: SectionDefinition): entry is RatedSection => entry.instrument === 'questions' || entry.instrument === 'competencies' || (entry.instrument === 'goals' && entry.scoring !== 'attainment');

/** The weight of a Relation in a section, or `null` when it does not answer it. */
export function relationWeight(entry: RatedSection, relation: Relation): number | null {
  if (entry.instrument === 'goals') {
    if (relation !== 'self' && relation !== 'manager') return null;
    return entry.answeredBy ? entry.answeredBy[relation] ?? null : relation === 'manager' ? 1 : 0;
  }
  const value = entry.answeredBy[relation];
  return value === undefined ? null : value;
}

/** Whether the template has an overall rating (else it is development-only: no rating). */
export const hasOverall = (definition: TemplateDefinition): boolean => definition.sections.some(entry => entry.instrument === 'overall');

/** The sections a Relation answers, in order. */
export const sectionsFor = (definition: TemplateDefinition, relation: Relation): RatedSection[] =>
  definition.sections.filter(isRated).filter(entry => definition.relations.includes(relation) && relationWeight(entry, relation) !== null);

/** What keeps a draft from being published; empty when it may be. */
export function publicationProblems(definition: TemplateDefinition, options: { readonly goalsAvailable?: boolean } = {}): DefinitionIssue[] {
  const problems: DefinitionIssue[] = [];
  const relations = new Set(definition.relations);
  if (relations.size !== definition.relations.length) problems.push({ path: ['relations'], message: 'relations_repeated' });
  if (!relations.has('manager')) problems.push({ path: ['relations'], message: 'manager_relation_required' });
  if ((definition.peerMinimum ?? 3) > (definition.peerMaximum ?? 8)) problems.push({ path: ['peerMinimum'], message: 'nomination_limits' });
  const overall = definition.sections.filter(entry => entry.instrument === 'overall');
  const potential = definition.sections.filter(entry => entry.instrument === 'potential');
  if (potential.length > 1 || (potential.length > 0) !== Boolean(definition.potentialScaleId)
    || (potential.length > 0 && (overall.length === 0 || new Set(potential[0]?.items.map(item => item.id)).size !== potential[0]?.items.length))
    || (definition.matrixId && potential.length === 0) || (definition.calibration && overall.length === 0)) {
    problems.push({ path: ['sections'], message: 'potential_invalid' });
  }
  if (overall.length > 1) problems.push({ path: ['sections'], message: 'one_overall' });
  if (overall.length === 1 && definition.ratingScaleId === null) problems.push({ path: ['ratingScaleId'], message: 'rating_scale_required' });
  if (overall.length === 0 && definition.ratingScaleId !== null) problems.push({ path: ['ratingScaleId'], message: 'rating_scale_without_overall' });
  const goals = definition.sections.filter(entry => entry.instrument === 'goals');
  if (!definition.sections.some(isRated) && goals.length === 0) problems.push({ path: ['sections'], message: 'no_rated_section' });
  if (goals.length > 1) problems.push({ path: ['sections'], message: 'one_goals_section' });
  if (goals.length > 0 && !options.goalsAvailable) problems.push({ path: ['sections'], message: 'goals_unavailable' });
  const ids = new Set<string>();
  definition.sections.forEach((entry, index) => {
    if (ids.has(entry.id)) problems.push({ path: ['sections', index, 'id'], message: 'section_repeated' });
    ids.add(entry.id);
    if (!isRated(entry)) return;
    const answering = RELATIONS.filter(relation => relationWeight(entry, relation) !== null && (entry.instrument !== 'goals' || entry.answeredBy || relations.has(relation)));
    if (entry.instrument === 'goals' && !entry.scale) problems.push({ path: ['sections', index, 'scale'], message: 'goals_scale_required' });
    if (answering.some(isAnonymousRelation) && definition.relations.some(relation => isAnonymousRelation(relation) && !answering.includes(relation))) {
      problems.push({ path: ['sections', index, 'answeredBy'], message: 'anonymous_form_must_match' });
    }
    if (answering.length === 0) problems.push({ path: ['sections', index, 'answeredBy'], message: 'section_unanswered' });
    for (const relation of answering) {
      if (!relations.has(relation)) problems.push({ path: ['sections', index, 'answeredBy', relation], message: 'relation_not_in_use' });
    }
    if (entry.instrument === 'questions') {
      const itemIds = new Set<string>();
      entry.items.forEach((item, itemIndex) => {
        if (itemIds.has(item.id)) problems.push({ path: ['sections', index, 'items', itemIndex, 'id'], message: 'item_repeated' });
        itemIds.add(item.id);
        if (item.kind === 'rating' && item.commentAtOrBelow !== undefined && item.commentAtOrBelow > entry.scale.points.length) {
          problems.push({ path: ['sections', index, 'items', itemIndex, 'commentAtOrBelow'], message: 'comment_point_outside_scale' });
        }
        if (item.kind === 'comment' && (item.allowNotApplicable || item.commentAtOrBelow !== undefined)) {
          problems.push({ path: ['sections', index, 'items', itemIndex], message: 'comment_options' });
        }
      });
      if (entry.computable && !entry.items.some(item => item.kind === 'rating')) problems.push({ path: ['sections', index, 'computable'], message: 'computable_without_ratings' });
    }
  });
  return problems;
}

// ---------------------------------------------------------------------------------------------
// Forms

/** A competency of the reviewee's pinned profile, with its scale levels, as a form shows it. */
export interface FormCompetency {
  readonly competencyId: string;
  readonly code: string;
  readonly versionId: string;
  readonly scaleVersionId: string;
  readonly expectedLevel: number;
  readonly name: LocalizedText;
  readonly description: LocalizedText;
  /** Level 1 first. */
  readonly levels: readonly { readonly level: number; readonly name: LocalizedText; readonly anchor: LocalizedText }[];
}

export interface FormPoint {
  readonly value: number;
  readonly label: LocalizedText;
  readonly anchor: LocalizedText | null;
}

/** One item of a generated form; `id` is the questionnaire item's. */
export interface FormItem {
  readonly id: string;
  readonly sectionId: string;
  readonly kind: ItemKind;
  readonly text: LocalizedText;
  readonly help: LocalizedText | null;
  /** Rating items: lowest first. */
  readonly points: readonly FormPoint[];
  readonly allowNotApplicable: boolean;
  readonly required: boolean;
  readonly weight: number;
  /** The comment item a rating asks for at or below `commentAtOrBelow`. */
  readonly comment: { readonly itemId: string; readonly atOrBelow: number } | null;
  /** The competency a rating is about (competencies sections). */
  readonly competency: { readonly competencyId: string; readonly code: string; readonly versionId: string; readonly scaleVersionId: string; readonly expectedLevel: number } | null;
  readonly goalRef?: string;
}

export interface FormSection {
  readonly id: string;
  readonly instrument: 'questions' | 'competencies' | 'goals';
  readonly title: LocalizedText;
  readonly description: LocalizedText | null;
  readonly items: readonly FormItem[];
}

/** A generated form, as performance keeps it beside the questionnaire version. */
export interface FormView {
  readonly relation: Relation;
  readonly sections: readonly FormSection[];
}

export interface BuiltForm {
  readonly form: FormView;
  readonly hash: string;
  /** The questionnaire definition published for it. */
  readonly questionnaire: {
    readonly key: string;
    readonly title: LocalizedText;
    readonly items: readonly Record<string, unknown>[];
  };
}

const itemId = (sectionId: string, item: string) => `${sectionId}__${item}`;

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function questionsItems(entry: QuestionsSection): FormItem[] {
  const points: FormPoint[] = entry.scale.points.map((value, index) => ({ value: index + 1, label: value.label, anchor: value.anchor ?? null }));
  return entry.items.map((item) => {
    const id = itemId(entry.id, item.id);
    const rating = item.kind === 'rating';
    return {
      id,
      sectionId: entry.id,
      kind: item.kind,
      text: item.text,
      help: item.help ?? null,
      points: rating ? points : [],
      allowNotApplicable: rating && (item.allowNotApplicable ?? false),
      required: rating ? true : item.required ?? false,
      weight: item.weight ?? 1,
      comment: rating && item.commentAtOrBelow !== undefined ? { itemId: `${id}__c`, atOrBelow: item.commentAtOrBelow } : null,
      competency: null,
    };
  });
}

function competencyItems(entry: CompetenciesSection, competencies: readonly FormCompetency[]): FormItem[] {
  return competencies.map((competency, index) => {
    const id = itemId(entry.id, `k${index + 1}`);
    const atOrBelow = entry.commentAtOrBelow !== undefined && entry.commentAtOrBelow <= competency.levels.length ? entry.commentAtOrBelow : null;
    return {
      id,
      sectionId: entry.id,
      kind: 'rating',
      text: competency.name,
      help: Object.keys(competency.description).length > 0 ? competency.description : null,
      points: competency.levels.map(level => ({ value: level.level, label: level.name, anchor: level.anchor })),
      allowNotApplicable: entry.allowNotApplicable ?? false,
      required: true,
      weight: 1,
      comment: atOrBelow === null ? null : { itemId: `${id}__c`, atOrBelow },
      competency: {
        competencyId: competency.competencyId,
        code: competency.code,
        versionId: competency.versionId,
        scaleVersionId: competency.scaleVersionId,
        expectedLevel: competency.expectedLevel,
      },
    };
  });
}

function goalItems(entry: GoalsSection, goals: GoalSnapshot | null | undefined, hashText: (text: string) => string): FormItem[] {
  const points = entry.scale?.points.map((point, index) => ({ value: index + 1, label: point.label, anchor: point.anchor ?? null })) ?? [];
  if (points.length === 0) return [];
  return (goals?.goals ?? []).flatMap(goal => goal.attainment === null
    ? []
    : [{
        id: itemId(entry.id, `g${hashText(goal.ref).slice(0, 24)}`), sectionId: entry.id, kind: 'rating' as const,
        text: { 'pt-br': goal.title }, help: null, points, allowNotApplicable: true, required: true,
        weight: goal.weight ?? 1, comment: null, competency: null, goalRef: goal.ref,
      }]);
}

/** The questionnaire items of a form: per rating a scale item, then its comment; comments as text. */
function questionnaireItems(form: FormView): Record<string, unknown>[] {
  const items: Record<string, unknown>[] = [];
  for (const entry of form.sections) {
    items.push({ id: `${entry.id}__h`, type: 'heading', text: entry.title });
    for (const item of entry.items) {
      if (item.kind === 'comment') {
        items.push({ id: item.id, type: 'text', text: item.text, required: item.required });
        continue;
      }
      const values = item.points.map(value => value.value);
      items.push({
        id: item.id,
        type: 'scale',
        text: item.text,
        scale: { min: Math.min(...values), max: Math.max(...values) },
        ...(item.allowNotApplicable ? { allowNotApplicable: true } : {}),
        ...(item.comment ? { commentAtOrBelow: { point: item.comment.atOrBelow, item: item.comment.itemId } } : {}),
      });
      if (item.comment) items.push({ id: item.comment.itemId, type: 'text', text: item.text, required: false });
    }
  }
  return items;
}

/**
 * The form one Relation answers in one review: the sections it answers, with the pinned
 * competencies as items (a competencies section with no competency is left out), and the
 * questionnaire definition to publish for it. `null` when the Relation answers nothing.
 */
export function buildForm(input: {
  readonly definition: TemplateDefinition;
  readonly relation: Relation;
  readonly title: LocalizedText;
  readonly competencies: readonly FormCompetency[];
  readonly goals?: GoalSnapshot | null;
}, hashText: (text: string) => string): BuiltForm | null {
  const sections: FormSection[] = [];
  for (const entry of sectionsFor(input.definition, input.relation)) {
    const items = entry.instrument === 'questions'
      ? questionsItems(entry)
      : entry.instrument === 'competencies'
        ? competencyItems(entry, input.competencies)
        : goalItems(entry, input.goals, hashText);
    if (items.length === 0) continue;
    sections.push({ id: entry.id, instrument: entry.instrument, title: entry.title, description: entry.description ?? null, items });
  }
  if (sections.length === 0) return null;
  const form: FormView = { relation: input.relation, sections };
  const items = questionnaireItems(form);
  const hash = hashText(canonical({ relation: isAnonymousRelation(input.relation) ? 'anonymous' : input.relation, title: input.title, sections, items }));
  return { form, hash, questionnaire: { key: `performance.form_${hash.slice(0, 32)}`, title: input.title, items } };
}

/** Every item of a form, in order. */
export const formItems = (form: FormView): FormItem[] => form.sections.flatMap(entry => entry.items);
