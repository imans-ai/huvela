/**
 * The answering page's pure logic: the wire types of the questionnaire routes (client code never
 * imports server types, ADR 0010), the text of a definition in the UI locale, and the answers a
 * form holds and sends. No Nuxt or Vue runtime import: tested by `test/client/questionnaire.test.ts`.
 */

export type IdentityMode = 'identified' | 'confidential' | 'anonymous';
/** The promise an anonymous questionnaire is opened under: a survey, or feedback from a small group of raters. */
export type Protocol = 'survey' | 'rater_group';
export type LocalizedText = Readonly<Record<string, string>>;

/** A one-level condition: the item is shown when the earlier item `item` was answered with one of `anyOf`. */
export interface ShowIf {
  readonly item: string;
  readonly anyOf: readonly string[];
}

interface ItemBase {
  readonly id: string;
  readonly text: LocalizedText;
  readonly help?: LocalizedText;
  readonly required?: boolean;
  readonly showIf?: ShowIf;
}

export interface ChoiceOption {
  readonly id: string;
  readonly text: LocalizedText;
}

export interface ScaleQuestion extends ItemBase {
  readonly type: 'scale';
  readonly scale: { readonly min: number; readonly max: number; readonly minLabel?: LocalizedText; readonly maxLabel?: LocalizedText };
  readonly allowNotApplicable?: boolean;
  /** The text item that becomes required when the answer is at or below `point`. */
  readonly commentAtOrBelow?: { readonly point: number; readonly item: string };
}
export interface ChoiceQuestion extends ItemBase {
  readonly type: 'single_choice';
  readonly options: readonly ChoiceOption[];
}
export interface MultipleChoiceQuestion extends ItemBase {
  readonly type: 'multi_choice';
  readonly options: readonly ChoiceOption[];
  readonly maxSelections?: number;
}
export interface NpsQuestion extends ItemBase {
  readonly type: 'nps';
  readonly allowNotApplicable?: boolean;
}
export interface TextQuestion extends ItemBase {
  readonly type: 'text';
  readonly maxLength?: number;
}
export interface DateQuestion extends ItemBase {
  readonly type: 'date';
}
export interface NumberQuestion extends ItemBase {
  readonly type: 'number';
  readonly min?: number;
  readonly max?: number;
  /** Decimal places an answer may have; default 0. */
  readonly decimals?: number;
}
export interface YesNoQuestion extends ItemBase {
  readonly type: 'yes_no';
}
/** Answered with the id of a Document the page uploaded. */
export interface AttachmentQuestion extends ItemBase {
  readonly type: 'attachment';
}
/** Answered with the id of a Person found through the admission's people search. */
export interface PersonQuestion extends ItemBase {
  readonly type: 'person';
}
/** A display-only title between questions. */
export interface Heading {
  readonly id: string;
  readonly type: 'heading';
  readonly text: LocalizedText;
  readonly help?: LocalizedText;
  readonly showIf?: ShowIf;
}

export type QuestionView
  = | ScaleQuestion
    | ChoiceQuestion
    | MultipleChoiceQuestion
    | NpsQuestion
    | TextQuestion
    | DateQuestion
    | NumberQuestion
    | YesNoQuestion
    | AttachmentQuestion
    | PersonQuestion
    | Heading;

export interface DefinitionView {
  readonly key: string;
  readonly title: LocalizedText;
  readonly description?: LocalizedText;
  readonly items: readonly QuestionView[];
}

/** What `GET /api/huvela/ui/questionnaire/admissions` answers, per admission. */
export interface AdmissionSummary {
  readonly id: string;
  readonly title: LocalizedText;
  readonly description: LocalizedText | null;
  readonly identityMode: IdentityMode;
  readonly questions: number;
}

/** What `GET /api/huvela/ui/questionnaire/admissions/[admissionId]` answers. */
export interface AdmissionToAnswer {
  readonly id: string;
  readonly state: 'admitted' | 'answered';
  readonly open: boolean;
  readonly identityMode: IdentityMode;
  /** Set for an anonymous questionnaire: the promise shown before the questions names it. */
  readonly protocol: Protocol | null;
  /** The smallest group whose results are shown. */
  readonly minGroupSize: number;
  readonly definition: DefinitionView;
}

/** The copy keys of the promise shown before the questions: by protocol when anonymous, else by identity mode. */
export function promiseKeys(admission: Pick<AdmissionToAnswer, 'identityMode' | 'protocol'>): { readonly title: string; readonly notice: string } {
  if (admission.identityMode === 'anonymous' && admission.protocol !== null) {
    return { title: `huvela.questionnaire.protocols.${admission.protocol}`, notice: `huvela.questionnaire.answer.notice.${admission.protocol}` };
  }
  return { title: `huvela.questionnaire.identity_modes.${admission.identityMode}`, notice: `huvela.questionnaire.answer.notice.${admission.identityMode}` };
}

/** What `GET /api/huvela/ui/questionnaire/admissions/[admissionId]/people` answers, per Person. */
export interface PersonOption {
  readonly personId: string;
  readonly displayName: string;
}

/** One answer as the form holds it: a point, an option, options, text, a date or an id. */
export type FormAnswer = number | string | string[] | null;
export type FormAnswers = Record<string, FormAnswer>;

/** The default length limit of a text question, as the server applies it. */
export const DEFAULT_TEXT_LENGTH = 2000;

/** The answer of a scale or eNPS question that allows it: "not applicable". */
export const NOT_APPLICABLE = 'not_applicable';

/** A stored text in `locale`, else Portuguese, else English, else whichever it has. */
export function localized(text: LocalizedText | undefined | null, locale: string): string {
  if (!text) return '';
  return text[locale] ?? text['pt-br'] ?? text.en ?? Object.values(text)[0] ?? '';
}

/** The answers of an untouched form: none for a heading. */
export function emptyAnswers(definition: DefinitionView): FormAnswers {
  return Object.fromEntries(definition.items
    .filter(item => item.type !== 'heading')
    .map(item => [item.id, item.type === 'multi_choice' ? [] : item.type === 'text' ? '' : null]));
}

/** Whether a form answer counts as given. */
function given(value: FormAnswer | undefined): boolean {
  if (value === null || value === undefined) return false;
  if (Array.isArray(value)) return value.length > 0;
  return typeof value === 'string' ? value.trim() !== '' : true;
}

/** Whether an item's condition, if any, is met by the form's answers, as the server decides it. */
function conditionMet(item: QuestionView, answers: FormAnswers): boolean {
  if (!item.showIf) return true;
  const { item: controlling, anyOf } = item.showIf;
  const value = answers[controlling] ?? null;
  if (typeof value === 'string') return anyOf.includes(value);
  return Array.isArray(value) && value.some(chosen => anyOf.includes(chosen));
}

/** One entry of the form as the renderer lays it out: the item and its question number (none for a heading). */
export interface ShownItem {
  readonly item: QuestionView;
  readonly number: number | null;
}

/** The items the form shows for these answers, in order, questions numbered from 1 and headings unnumbered. */
export function shownItems(definition: DefinitionView, answers: FormAnswers): ShownItem[] {
  let number = 0;
  return definition.items.filter(item => conditionMet(item, answers)).map((item) => {
    if (item.type === 'heading') return { item, number: null };
    number += 1;
    return { item, number };
  });
}

/** The text items the form's scale answers require: a comment at or below the point. */
function requiredComments(definition: DefinitionView, answers: FormAnswers): Set<string> {
  const required = new Set<string>();
  for (const item of definition.items) {
    if (item.type !== 'scale' || !item.commentAtOrBelow || !conditionMet(item, answers)) continue;
    const value = answers[item.id];
    if (typeof value === 'number' && value <= item.commentAtOrBelow.point) required.add(item.commentAtOrBelow.item);
  }
  return required;
}

/** Whether a shown question must be answered now: required, or a comment its scale answer asks for. */
export function isRequiredNow(definition: DefinitionView, item: QuestionView, answers: FormAnswers): boolean {
  if (item.type === 'heading') return false;
  return (item.required ?? true) || requiredComments(definition, answers).has(item.id);
}

/** The required questions the form has not answered, in order, so the page can mark them before sending. */
export function unanswered(definition: DefinitionView, answers: FormAnswers): string[] {
  const comments = requiredComments(definition, answers);
  return shownItems(definition, answers)
    .map(({ item }) => item)
    .filter(item => item.type !== 'heading' && ((item.required ?? true) || comments.has(item.id)) && !given(answers[item.id]))
    .map(item => item.id);
}

/** The body the answers route takes: every given answer of a shown question, nothing for the rest. */
export function answersToSend(definition: DefinitionView, answers: FormAnswers): Record<string, FormAnswer> {
  const sent: Record<string, FormAnswer> = {};
  for (const { item } of shownItems(definition, answers)) {
    if (item.type === 'heading') continue;
    const value = answers[item.id];
    if (given(value)) sent[item.id] = typeof value === 'string' ? value.trim() : value!;
  }
  return sent;
}

/** The item ids an `invalid_input` from the answers route names (`answers.<id>`). */
export function refusedItems(fields: readonly string[]): string[] {
  return fields.filter(field => field.startsWith('answers.')).map(field => field.slice('answers.'.length));
}

/** The points of a scale or eNPS question, low to high. */
export function pointsOf(item: QuestionView): number[] {
  if (item.type === 'nps') return Array.from({ length: 11 }, (_, i) => i);
  if (item.type === 'scale') return Array.from({ length: item.scale.max - item.scale.min + 1 }, (_, i) => item.scale.min + i);
  return [];
}

/**
 * The control the renderer draws for a question:
 * - `points`: a row of numbered cards (scale, eNPS), wrapping on a phone;
 * - `choices`: one card per option in a column (single and multiple choice);
 * - `yes_no`: two cards side by side;
 * - `text`, `date`, `number`, `person`, `attachment`: one full-width field;
 * - `heading`: a title, no field.
 */
export type QuestionControl = 'points' | 'choices' | 'yes_no' | 'text' | 'date' | 'number' | 'person' | 'attachment' | 'heading';

export function controlOf(item: QuestionView): QuestionControl {
  switch (item.type) {
    case 'scale':
    case 'nps':
      return 'points';
    case 'single_choice':
    case 'multi_choice':
      return 'choices';
    default:
      return item.type;
  }
}

/** The cards of a points question: each point, then "not applicable" when the item allows it. */
export function pointCards(item: QuestionView, notApplicableLabel: string): { value: number | string; label: string }[] {
  const cards: { value: number | string; label: string }[] = pointsOf(item).map(point => ({ value: point, label: String(point) }));
  if ((item.type === 'scale' || item.type === 'nps') && item.allowNotApplicable) cards.push({ value: NOT_APPLICABLE, label: notApplicableLabel });
  return cards;
}

/** The step a number field moves by: 1 for whole numbers, else the smallest decimal place allowed. */
export function numberStep(item: NumberQuestion): number {
  const decimals = item.decimals ?? 0;
  return decimals === 0 ? 1 : Number(`0.${'0'.repeat(decimals - 1)}1`);
}
