/**
 * The Questionnaire definition (ADR 0009): one validated document per published version, the item
 * index derived from it, the rules a new version must keep towards the previous one, and the
 * check of a Respondent's answers against the version they answer.
 *
 * - Item and option ids are stable codes chosen by the area (`q_workload`, `agree`). Answers,
 *   scoring and aggregates refer to them, never to positions.
 * - After publication an item or an option can be hidden in a later version, never removed, and an
 *   item never changes its type or its scale.
 * - Texts are stored per data locale (`{ 'pt-br': '…', en: '…' }`); definitions published from
 *   code carry all three UI locales.
 *
 * Item types: `scale`, `nps`, `single_choice`, `multi_choice` and `text` from the
 * start; `date` (`YYYY-MM-DD`), `number` (with optional bounds and decimal places, stored as exact
 * decimal text), `yes_no`, `attachment` (the id of a Document, never bytes) and `person` (the id of
 * a Person the asker can find in the directory); and `heading`, a display-only title that takes no
 * answer.
 *
 * Definition options:
 * - `showIf: { item, anyOf }` shows an item only when an earlier `single_choice`, `multi_choice`
 *   or `yes_no` item was answered with one of `anyOf`. One level: the item it names has no
 *   `showIf` of its own. A hidden-by-condition item is not validated and its answer is not stored.
 * - `allowNotApplicable` on `scale` and `nps` offers "not applicable" (`NOT_APPLICABLE`), stored
 *   as its own answer, counted apart and left out of means and scores.
 * - `commentAtOrBelow: { point, item }` on a `scale` requires the `text` item `item` when the
 *   answer is at or below `point`.
 */
import { z } from 'zod';
import { HuvelaError } from '../../errors';
import { Id } from '../../ids';
import { LocalDate } from '../../time';

export const ITEM_TYPES = [
  'scale', 'single_choice', 'multi_choice', 'nps', 'text', 'date', 'number', 'yes_no', 'attachment', 'person', 'heading',
] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

/** The item types whose answer names a Document or a Person: never asked in an anonymous collection. */
export const IDENTIFYING_ITEM_TYPES = ['attachment', 'person'] as const satisfies readonly ItemType[];

/** The answer of a `scale` or `nps` item that allows it: "not applicable". */
export const NOT_APPLICABLE = 'not_applicable';

/** The two options of a `yes_no` item. */
export const YES_NO = ['yes', 'no'] as const;

/** The longest free text an item may accept. */
export const MAX_TEXT_LENGTH = 5000;
/** The most points a scale may have (a 0–10 scale has eleven). */
const MAX_SCALE_POINTS = 11;
/** The most decimal places a `number` item may take. */
const MAX_DECIMALS = 4;
/** The largest magnitude a `number` answer may have, so it stays exact in a JSON number. */
const MAX_NUMBER = 1_000_000_000_000;

const CODE = /^[a-z][a-z0-9_]*$/;
const KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;

const code = z.string().regex(CODE, 'A code is snake_case');
const localizedText = z.record(z.string().regex(/^[a-z]{2}(-[a-z]{2})?$/), z.string().trim().min(1).max(2000))
  .refine(text => Object.keys(text).length > 0, 'A text has at least one locale');

const option = z.object({ id: code, text: localizedText, hidden: z.boolean().optional() }).strict();

/** The one-level condition of an item: shown when an earlier choice item has one of these answers. */
const showIf = z.object({ item: code, anyOf: z.array(code).min(1) }).strict();

const base = {
  id: code,
  text: localizedText,
  help: localizedText.optional(),
  /** Default `true`. */
  required: z.boolean().optional(),
  hidden: z.boolean().optional(),
  showIf: showIf.optional(),
};

const item = z.discriminatedUnion('type', [
  z.object({
    ...base,
    type: z.literal('scale'),
    scale: z.object({
      min: z.number().int().min(0),
      max: z.number().int(),
      minLabel: localizedText.optional(),
      maxLabel: localizedText.optional(),
    }).strict().refine(scale => scale.max > scale.min && scale.max - scale.min + 1 <= MAX_SCALE_POINTS, {
      message: `A scale runs upwards over at most ${MAX_SCALE_POINTS} points`,
    }),
    allowNotApplicable: z.boolean().optional(),
    /** The `text` item that becomes required when the answer is at or below `point`. */
    commentAtOrBelow: z.object({ point: z.number().int(), item: code }).strict().optional(),
  }).strict(),
  z.object({ ...base, type: z.literal('single_choice'), options: z.array(option).min(2) }).strict(),
  z.object({ ...base, type: z.literal('multi_choice'), options: z.array(option).min(2), maxSelections: z.number().int().min(1).optional() }).strict(),
  z.object({ ...base, type: z.literal('nps'), allowNotApplicable: z.boolean().optional() }).strict(),
  z.object({ ...base, type: z.literal('text'), maxLength: z.number().int().min(1).max(MAX_TEXT_LENGTH).optional() }).strict(),
  z.object({ ...base, type: z.literal('date') }).strict(),
  z.object({
    ...base,
    type: z.literal('number'),
    min: z.number().min(-MAX_NUMBER).max(MAX_NUMBER).optional(),
    max: z.number().min(-MAX_NUMBER).max(MAX_NUMBER).optional(),
    /** Decimal places an answer may have; default 0 (whole numbers). */
    decimals: z.number().int().min(0).max(MAX_DECIMALS).optional(),
  }).strict().refine(entry => entry.min === undefined || entry.max === undefined || entry.min <= entry.max, {
    message: 'A number item\'s minimum is not above its maximum',
    path: ['max'],
  }),
  z.object({ ...base, type: z.literal('yes_no') }).strict(),
  z.object({ ...base, type: z.literal('attachment') }).strict(),
  z.object({ ...base, type: z.literal('person') }).strict(),
  z.object({ id: code, type: z.literal('heading'), text: localizedText, help: localizedText.optional(), hidden: z.boolean().optional(), showIf: showIf.optional() }).strict(),
]);

type Item = z.infer<typeof item>;

/** The answers an item may be conditioned on: its option ids, or yes and no. */
function conditionValues(entry: Item): readonly string[] | null {
  if (entry.type === 'yes_no') return YES_NO;
  if (entry.type === 'single_choice' || entry.type === 'multi_choice') return entry.options.map(choice => choice.id);
  return null;
}

type Issues = z.core.$RefinementCtx;

/** `showIf`: an earlier, unconditioned choice item, one of its answers, and visible when the item is. */
function checkCondition(items: readonly Item[], index: number, context: Issues): void {
  const entry = items[index]!;
  if (!entry.showIf) return;
  const path = ['items', index, 'showIf'];
  const position = items.findIndex(other => other.id === entry.showIf!.item);
  const controlling = items[position];
  if (!controlling || position >= index) {
    context.addIssue({ code: 'custom', path: [...path, 'item'], message: 'A condition names an earlier item' });
    return;
  }
  const values = conditionValues(controlling);
  if (values === null) {
    context.addIssue({ code: 'custom', path: [...path, 'item'], message: 'A condition names a choice or yes/no item' });
    return;
  }
  if (controlling.showIf) context.addIssue({ code: 'custom', path: [...path, 'item'], message: 'A condition names an item that has no condition of its own' });
  if (controlling.hidden && !entry.hidden) context.addIssue({ code: 'custom', path: [...path, 'item'], message: 'A condition names a visible item' });
  entry.showIf.anyOf.forEach((value, position) => {
    if (!values.includes(value)) context.addIssue({ code: 'custom', path: [...path, 'anyOf', position], message: `${value} is not an answer of ${controlling.id}` });
  });
}

/** `commentAtOrBelow`: a point of the scale and another visible, unconditioned text item. */
function checkComment(items: readonly Item[], index: number, context: Issues): void {
  const entry = items[index]!;
  if (entry.type !== 'scale' || !entry.commentAtOrBelow) return;
  const { point, item: commentId } = entry.commentAtOrBelow;
  const path = ['items', index, 'commentAtOrBelow'];
  if (point < entry.scale.min || point > entry.scale.max) context.addIssue({ code: 'custom', path: [...path, 'point'], message: 'A point of the scale' });
  const comment = items.find(other => other.id === commentId);
  if (!comment || comment.type !== 'text' || comment.id === entry.id) {
    context.addIssue({ code: 'custom', path: [...path, 'item'], message: 'A comment is asked by a text item' });
    return;
  }
  if (comment.showIf || (comment.hidden && !entry.hidden)) {
    context.addIssue({ code: 'custom', path: [...path, 'item'], message: 'A comment item is visible and has no condition' });
  }
}

const definitionSchema = z.object({
  /** `<module>.<name>`: the Questionnaire this is a version of (`climate.pulse`). */
  key: z.string().regex(KEY, 'A Questionnaire key is <module>.<name>'),
  title: localizedText,
  description: localizedText.optional(),
  items: z.array(item).min(1).max(200),
}).strict().superRefine((definition, context) => {
  const seen = new Set<string>();
  definition.items.forEach((entry, index) => {
    checkCondition(definition.items, index, context);
    checkComment(definition.items, index, context);
    if (seen.has(entry.id)) context.addIssue({ code: 'custom', path: ['items', index, 'id'], message: `Item id ${entry.id} is used twice` });
    seen.add(entry.id);
    if ('options' in entry) {
      const options = new Set<string>();
      entry.options.forEach((choice, position) => {
        if (options.has(choice.id)) context.addIssue({ code: 'custom', path: ['items', index, 'options', position, 'id'], message: `Option id ${choice.id} is used twice` });
        options.add(choice.id);
      });
      if (entry.options.filter(choice => !choice.hidden).length < 2 && !entry.hidden) {
        context.addIssue({ code: 'custom', path: ['items', index, 'options'], message: 'A choice offers at least two visible options' });
      }
    }
  });
  if (definition.items.every(entry => entry.hidden || entry.type === 'heading')) {
    context.addIssue({ code: 'custom', path: ['items'], message: 'At least one question is visible' });
  }
});

export type LocalizedText = Readonly<Record<string, string>>;
export type QuestionnaireDefinition = z.infer<typeof definitionSchema>;
export type QuestionnaireItem = QuestionnaireDefinition['items'][number];

/** The definition document, validated; `invalid_input` names every refused path. */
export function parseDefinition(input: unknown): QuestionnaireDefinition {
  const parsed = definitionSchema.safeParse(input);
  if (!parsed.success) {
    throw new HuvelaError('invalid_input', {
      message: 'The Questionnaire definition is not valid',
      details: { issues: parsed.error.issues.map(issue => ({ path: issue.path, message: issue.message })) },
    });
  }
  return parsed.data;
}

/** A JSON value with its object keys sorted, so that two equal documents print the same. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical((value as Record<string, unknown>)[key])]));
}

/** Whether two definitions are the same document, whatever the order of their keys. */
export function sameDefinition(a: QuestionnaireDefinition, b: QuestionnaireDefinition): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

/** A problem that keeps a new version from following the previous one. */
export interface EvolutionProblem {
  readonly rule: 'item_removed' | 'item_retyped' | 'option_removed';
  readonly item: string;
  readonly option?: string;
}

/**
 * What a new version breaks of the previous one: an item or option that disappeared (hide it
 * instead) or an item whose type or scale changed (add a new item instead). Answers already
 * stored keep meaning what they meant.
 */
export function evolutionProblems(previous: QuestionnaireDefinition, next: QuestionnaireDefinition): EvolutionProblem[] {
  const problems: EvolutionProblem[] = [];
  const nextItems = new Map(next.items.map(entry => [entry.id, entry]));
  for (const before of previous.items) {
    const after = nextItems.get(before.id);
    if (!after) {
      problems.push({ rule: 'item_removed', item: before.id });
      continue;
    }
    const retyped = after.type !== before.type
      || (before.type === 'scale' && after.type === 'scale' && (before.scale.min !== after.scale.min || before.scale.max !== after.scale.max));
    if (retyped) {
      problems.push({ rule: 'item_retyped', item: before.id });
      continue;
    }
    if ('options' in before && 'options' in after) {
      const kept = new Set(after.options.map(choice => choice.id));
      for (const choice of before.options) {
        if (!kept.has(choice.id)) problems.push({ rule: 'option_removed', item: before.id, option: choice.id });
      }
    }
  }
  return problems;
}

/** One row of the item index: what SQL needs to know about an item without reading the document. */
export interface IndexedItem {
  readonly key: string;
  readonly type: ItemType;
  readonly position: number;
  readonly required: boolean;
  readonly hidden: boolean;
}

/** Whether an item asks for an answer by default: every item but a heading, unless it says `required: false`. */
export function isRequired(entry: QuestionnaireItem): boolean {
  return entry.type !== 'heading' && (entry.required ?? true);
}

export function itemIndex(definition: QuestionnaireDefinition): IndexedItem[] {
  return definition.items.map((entry, position) => ({
    key: entry.id,
    type: entry.type,
    position,
    required: isRequired(entry),
    hidden: entry.hidden ?? false,
  }));
}

/**
 * One answer as the Respondent sends it, by item id: a number (scale, eNPS, number), an option id
 * (single choice, `yes`/`no`, `not_applicable`), option ids, text, a date (`YYYY-MM-DD`) or an id
 * (a Document, a Person).
 */
export type AnswerValue = number | string | readonly string[] | null;

/** One stored answer row: a number, an option or a text. A multiple choice gives one row per option. */
export interface AnswerRow {
  readonly item: string;
  readonly number: number | null;
  readonly option: string | null;
  readonly text: string | null;
}

interface Issue {
  readonly path: readonly (string | number)[];
  readonly message: string;
}

/** Whether a row is a "not applicable" answer. */
export const isNotApplicable = (row: AnswerRow): boolean => row.number === null && row.option === NOT_APPLICABLE;

/** A number as exact decimal text with at most `decimals` places, or `null` when it has more. */
function decimalText(value: number, decimals: number): string | null {
  const text = String(value);
  const match = /^-?\d+(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  return (match[1]?.length ?? 0) <= decimals ? text : null;
}

function answerRowsOf(entry: Exclude<QuestionnaireItem, { type: 'heading' }>, value: Exclude<AnswerValue, null>): AnswerRow[] | string {
  const row = { item: entry.id, number: null, option: null, text: null };
  switch (entry.type) {
    case 'scale':
    case 'nps': {
      if (value === NOT_APPLICABLE && entry.allowNotApplicable) return [{ ...row, option: NOT_APPLICABLE }];
      const [min, max] = entry.type === 'scale' ? [entry.scale.min, entry.scale.max] : [0, 10];
      if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
        return entry.allowNotApplicable ? `A whole number from ${min} to ${max}, or not applicable` : `A whole number from ${min} to ${max}`;
      }
      return [{ ...row, number: value }];
    }
    case 'single_choice': {
      if (typeof value !== 'string' || !entry.options.some(choice => choice.id === value && !choice.hidden)) return 'One of the options offered';
      return [{ ...row, option: value }];
    }
    case 'yes_no': {
      if (typeof value !== 'string' || !(YES_NO as readonly string[]).includes(value)) return 'Yes or no';
      return [{ ...row, option: value }];
    }
    case 'multi_choice': {
      const offered = new Set(entry.options.filter(choice => !choice.hidden).map(choice => choice.id));
      if (!Array.isArray(value) || value.length === 0) return 'At least one of the options offered';
      const chosen = value as readonly unknown[];
      if (new Set(chosen).size !== chosen.length || !chosen.every(choice => typeof choice === 'string' && offered.has(choice))) {
        return 'Distinct options among those offered';
      }
      if (entry.maxSelections !== undefined && chosen.length > entry.maxSelections) return `At most ${entry.maxSelections} options`;
      return (chosen as string[]).map(choice => ({ ...row, option: choice }));
    }
    case 'text': {
      const max = entry.maxLength ?? 2000;
      if (typeof value !== 'string') return 'Text';
      const text = value.trim();
      if (text.length > max) return `At most ${max} characters`;
      return text === '' ? [] : [{ ...row, text }];
    }
    case 'date': {
      if (typeof value !== 'string' || !LocalDate.is(value)) return 'A date as YYYY-MM-DD';
      return [{ ...row, text: value }];
    }
    case 'number': {
      const decimals = entry.decimals ?? 0;
      if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > MAX_NUMBER) return 'A number';
      const text = decimalText(value, decimals);
      if (text === null) return decimals === 0 ? 'A whole number' : `A number with at most ${decimals} decimal places`;
      if ((entry.min !== undefined && value < entry.min) || (entry.max !== undefined && value > entry.max)) {
        return `A number from ${entry.min ?? '…'} to ${entry.max ?? '…'}`;
      }
      return [{ ...row, text }];
    }
    case 'attachment':
    case 'person': {
      if (typeof value !== 'string' || !Id.is(value)) return entry.type === 'attachment' ? 'A Document id' : 'A Person id';
      return [{ ...row, text: value.toLowerCase() }];
    }
  }
}

/**
 * Whether an item is shown for these answers: visible, and its condition (if any) met by the
 * answer of the item it names, an option id or a list of them.
 */
export function isShown(entry: QuestionnaireItem, answers: Readonly<Record<string, AnswerValue | undefined>>): boolean {
  if (entry.hidden) return false;
  if (!entry.showIf) return true;
  const { item, anyOf } = entry.showIf;
  const value = answers[item] ?? null;
  if (typeof value === 'string') return anyOf.includes(value);
  return Array.isArray(value) && value.some(chosen => anyOf.includes(chosen));
}

/** The text items a scale's answer requires: its comment, when the answer is at or below the point. */
function requiredComments(definition: QuestionnaireDefinition, rows: readonly AnswerRow[]): Set<string> {
  const required = new Set<string>();
  for (const entry of definition.items) {
    if (entry.type !== 'scale' || !entry.commentAtOrBelow) continue;
    const answer = rows.find(row => row.item === entry.id);
    if (answer?.number != null && answer.number <= entry.commentAtOrBelow.point) required.add(entry.commentAtOrBelow.item);
  }
  return required;
}

/**
 * The rows to store for a Respondent's answers, checked against the version they answer: every
 * required shown item is answered, nothing answers a hidden, unknown or heading item, and each
 * value fits its item. A blank text or a `null` counts as not answered. An item whose condition
 * is not met is not checked and its answer is dropped; a scale answered at or below its comment
 * point requires its comment. `invalid_input` names every refused item (`path: ['answers', '<item
 * id>']`), so the form can mark each one. A draft (`{ draft: true }`) is checked the same way
 * except that nothing is required yet.
 */
export function answerRows(definition: QuestionnaireDefinition, answers: Readonly<Record<string, AnswerValue>>, options: { draft?: boolean } = {}): AnswerRow[] {
  const issues: Issue[] = [];
  const rows: AnswerRow[] = [];
  const items = new Map(definition.items.map(entry => [entry.id, entry]));
  for (const id of Object.keys(answers)) {
    const entry = items.get(id);
    if (!entry || entry.hidden || entry.type === 'heading') issues.push({ path: ['answers', id], message: 'Not an item of this Questionnaire' });
  }
  const produced = new Map<string, AnswerRow[] | string>();
  for (const entry of definition.items) {
    if (entry.type === 'heading' || !isShown(entry, answers)) continue;
    const value = answers[entry.id] ?? null;
    produced.set(entry.id, value === null ? [] : answerRowsOf(entry, value));
  }
  const comments = requiredComments(definition, [...produced.values()].flatMap(result => (typeof result === 'string' ? [] : result)));
  for (const [id, result] of produced) {
    if (typeof result === 'string') {
      issues.push({ path: ['answers', id], message: result });
      continue;
    }
    if (result.length === 0 && !options.draft) {
      if (isRequired(items.get(id)!)) {
        issues.push({ path: ['answers', id], message: 'Required' });
        continue;
      }
      if (comments.has(id)) {
        issues.push({ path: ['answers', id], message: 'A comment is required for this answer' });
        continue;
      }
    }
    rows.push(...result);
  }
  if (issues.length > 0) {
    throw new HuvelaError('invalid_input', {
      i18nKey: 'huvela.questionnaire.errors.answers_invalid',
      message: 'Some answers are missing or do not fit their question',
      details: { issues },
    });
  }
  return rows;
}
