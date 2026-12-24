/**
 * What a Survey asks: its elements, the rules a published Survey keeps, the estimated minutes and
 * the questionnaire definition published for the engine. Pure.
 *
 * - An element is a Question Bank item (by key, so Rounds compare by key), a heading that pages a
 *   long survey on a phone, an open question (at most three, 1,000 characters, optionally placed
 *   after the scored item it comments), or an item written for the Survey: a scale anywhere, a
 *   choice only in a `custom` Survey (in anonymous kinds choice questions come only from the bank).
 * - Every item is optional; there is no "not applicable" and no conditional logic.
 * - At most 60 items and one eNPS item; every text in every declared locale.
 * - Minutes: ⌈(12 s × closed items + 60 s × open questions) ÷ 60⌉.
 */
import type { LocalizedText } from '../kinds';

export const SURVEY_KINDS = ['climate', 'pulse', 'enps', 'journey', 'custom'] as const;
export type SurveyKind = (typeof SURVEY_KINDS)[number];

export const BANK_ITEM_TYPES = ['scale', 'nps', 'single_choice', 'multi_choice'] as const;
export type BankItemType = (typeof BANK_ITEM_TYPES)[number];

export const POLARITIES = ['positive', 'negative'] as const;
export type Polarity = (typeof POLARITIES)[number];

export const OWN_ITEM_TYPES = ['scale', 'single_choice', 'multi_choice'] as const;
export type OwnItemType = (typeof OWN_ITEM_TYPES)[number];

export const MAX_ITEMS = 60;
export const MAX_OPEN_QUESTIONS = 3;
export const OPEN_QUESTION_LENGTH = 1000;
export const MAX_TEMPLATE_MINUTES = 10;

export interface ChoiceOption {
  readonly id: string;
  readonly text: LocalizedText;
}

/** A bank item as the design reads it, shipped or the Organization's. */
export interface BankItem {
  readonly key: string;
  readonly theme: string;
  readonly type: BankItemType;
  readonly polarity: Polarity;
  readonly text: LocalizedText;
  readonly options: readonly ChoiceOption[];
  readonly active: boolean;
}

export type SurveyElement
  = | { readonly kind: 'bank'; readonly key: string }
    | { readonly kind: 'heading'; readonly id: string; readonly text: LocalizedText }
    | { readonly kind: 'open'; readonly id: string; readonly text: LocalizedText; readonly commentFor?: string | null }
    | { readonly kind: 'own'; readonly id: string; readonly type: OwnItemType; readonly text: LocalizedText; readonly options?: readonly ChoiceOption[] };

/** The working copy of a Survey and each published revision. */
export interface SurveyContent {
  readonly title: LocalizedText;
  readonly purpose: LocalizedText;
  readonly locales: readonly string[];
  readonly elements: readonly SurveyElement[];
}

export interface ContentIssue {
  readonly path: readonly (string | number)[];
  readonly code: string;
}

const ELEMENT_ID = /^[a-z][a-z0-9_]{0,39}$/;

/** The engine item id of an element: `b_<theme>_<n>` for a bank key, `x_<id>` for the Survey's own. */
export function itemIdOf(element: SurveyElement): string {
  if (element.kind === 'bank') return `b_${element.key.replace(/^bank\./, '').replaceAll('.', '_')}`;
  return `x_${element.id}`;
}

/** Whether the element takes an answer that counts as a closed item. */
const isClosed = (element: SurveyElement, bank: ReadonlyMap<string, BankItem>) =>
  element.kind === 'own' || (element.kind === 'bank' && bank.has(element.key));

/** Estimated minutes on the invitation. */
export function estimatedMinutes(elements: readonly SurveyElement[]): number {
  const closed = elements.filter(element => element.kind === 'bank' || element.kind === 'own').length;
  const open = elements.filter(element => element.kind === 'open').length;
  return Math.ceil((12 * closed + 60 * open) / 60);
}

/** Structural problems a draft may not even be saved with: unknown keys, duplicate or malformed ids. */
export function shapeIssues(content: SurveyContent, bank: ReadonlyMap<string, BankItem>): ContentIssue[] {
  const issues: ContentIssue[] = [];
  const ids = new Set<string>();
  content.elements.forEach((element, index) => {
    const path = ['elements', index];
    if (element.kind === 'bank') {
      if (!bank.has(element.key)) issues.push({ path: [...path, 'key'], code: 'bank_item_unknown' });
    }
    else if (!ELEMENT_ID.test(element.id)) issues.push({ path: [...path, 'id'], code: 'element_id_invalid' });
    const id = itemIdOf(element);
    if (ids.has(id)) issues.push({ path, code: 'element_repeated' });
    ids.add(id);
  });
  return issues;
}

function missingLocales(text: LocalizedText | undefined, locales: readonly string[]): boolean {
  return locales.some(locale => !text?.[locale]?.trim());
}

/**
 * Everything that keeps a Survey from being published, each on its path (empty: it may be
 * published). `kind` decides which item types the Survey may write itself.
 */
export function publishIssues(kind: SurveyKind, content: SurveyContent, bank: ReadonlyMap<string, BankItem>): ContentIssue[] {
  const issues = shapeIssues(content, bank);
  const { locales } = content;
  if (locales.length === 0) issues.push({ path: ['locales'], code: 'locales_required' });
  if (missingLocales(content.title, locales)) issues.push({ path: ['title'], code: 'text_every_locale' });
  if (missingLocales(content.purpose, locales)) issues.push({ path: ['purpose'], code: 'text_every_locale' });
  const elements = content.elements;
  const closed = elements.filter(element => isClosed(element, bank));
  const open = elements.filter(element => element.kind === 'open');
  if (closed.length === 0) issues.push({ path: ['elements'], code: 'no_question' });
  if (closed.length + open.length > MAX_ITEMS) issues.push({ path: ['elements'], code: 'too_many_items' });
  if (open.length > MAX_OPEN_QUESTIONS) issues.push({ path: ['elements'], code: 'too_many_open_questions' });
  const nps = elements.filter(element => element.kind === 'bank' && bank.get(element.key)?.type === 'nps');
  if (nps.length > 1) issues.push({ path: ['elements'], code: 'one_enps_item' });
  elements.forEach((element, index) => {
    const path = ['elements', index];
    if (element.kind === 'bank') {
      const item = bank.get(element.key);
      if (!item) return;
      if (!item.active) issues.push({ path, code: 'bank_item_inactive' });
      if (missingLocales(item.text, locales)) issues.push({ path, code: 'text_every_locale' });
      if (item.options.some(option => missingLocales(option.text, locales))) issues.push({ path, code: 'text_every_locale' });
      return;
    }
    if (missingLocales(element.text, locales)) issues.push({ path: [...path, 'text'], code: 'text_every_locale' });
    if (element.kind === 'open') {
      if (Object.values(element.text).some(text => text.length > OPEN_QUESTION_LENGTH)) issues.push({ path: [...path, 'text'], code: 'text_too_long' });
      if (element.commentFor) {
        const scored = elements.slice(0, index).find(other => other.kind !== 'heading' && other.kind !== 'open' && itemIdOf(other) === element.commentFor);
        if (!scored) issues.push({ path: [...path, 'commentFor'], code: 'comment_for_earlier_item' });
      }
    }
    if (element.kind === 'own') {
      if (element.type !== 'scale' && kind !== 'custom') issues.push({ path: [...path, 'type'], code: 'own_choice_custom_only' });
      if (element.type !== 'scale') {
        const options = element.options ?? [];
        if (options.length < 2) issues.push({ path: [...path, 'options'], code: 'two_options' });
        if (new Set(options.map(option => option.id)).size !== options.length || options.some(option => !ELEMENT_ID.test(option.id))) {
          issues.push({ path: [...path, 'options'], code: 'option_ids' });
        }
        if (options.some(option => missingLocales(option.text, locales))) issues.push({ path: [...path, 'options'], code: 'text_every_locale' });
      }
    }
  });
  return issues;
}

/** Only the declared locales of a text, so the engine shows nothing the Survey did not promise. */
function inLocales(text: LocalizedText, locales: readonly string[]): Record<string, string> {
  return Object.fromEntries(locales.flatMap(locale => (text[locale] ? [[locale, text[locale]]] : [])));
}

/** One engine item, as `publishQuestionnaire` takes it. */
export type EngineItem = Readonly<Record<string, unknown>> & { readonly id: string; readonly type: string };

export interface EngineDefinition {
  readonly key: string;
  readonly title: Record<string, string>;
  readonly description: Record<string, string>;
  readonly items: readonly EngineItem[];
}

/**
 * The questionnaire definition of a revision: its elements in order, every item optional, and
 * every item of the previous revision it no longer asks kept hidden (the engine never removes an
 * item). `agreement` labels the ends of the 1–5 scale.
 */
export function engineDefinition(input: {
  readonly key: string;
  readonly content: SurveyContent;
  readonly bank: ReadonlyMap<string, BankItem>;
  readonly agreement: { readonly minLabel: LocalizedText; readonly maxLabel: LocalizedText };
  readonly previous: EngineDefinition | null;
}): EngineDefinition {
  const { locales } = input.content;
  const scale = { min: 1, max: 5, minLabel: inLocales(input.agreement.minLabel, locales), maxLabel: inLocales(input.agreement.maxLabel, locales) };
  const options = (list: readonly ChoiceOption[]) => list.map(option => ({ id: option.id, text: inLocales(option.text, locales) }));
  const items: EngineItem[] = input.content.elements.map((element): EngineItem => {
    const id = itemIdOf(element);
    if (element.kind === 'heading') return { id, type: 'heading', text: inLocales(element.text, locales) };
    if (element.kind === 'open') return { id, type: 'text', text: inLocales(element.text, locales), required: false, maxLength: OPEN_QUESTION_LENGTH };
    if (element.kind === 'own') {
      if (element.type === 'scale') return { id, type: 'scale', text: inLocales(element.text, locales), required: false, scale };
      return { id, type: element.type, text: inLocales(element.text, locales), required: false, options: options(element.options ?? []) };
    }
    const item = input.bank.get(element.key)!;
    if (item.type === 'scale') return { id, type: 'scale', text: inLocales(item.text, locales), required: false, scale };
    if (item.type === 'nps') return { id, type: 'nps', text: inLocales(item.text, locales), required: false };
    return { id, type: item.type, text: inLocales(item.text, locales), required: false, options: options(item.options) };
  });
  const asked = new Set(items.map(item => item.id));
  const kept = (input.previous?.items ?? []).filter(item => !asked.has(item.id)).map(item => ({ ...item, hidden: true }));
  return {
    key: input.key,
    title: inLocales(input.content.title, locales),
    description: inLocales(input.content.purpose, locales),
    items: [...items, ...kept],
  };
}

/** What a Round needs to know about each item of a revision: its Theme, type and polarity. */
export interface RevisionItem {
  readonly id: string;
  readonly bankKey: string | null;
  readonly theme: string | null;
  readonly type: 'scale' | 'nps' | 'single_choice' | 'multi_choice' | 'text';
  readonly polarity: Polarity;
}

export function revisionItems(content: SurveyContent, bank: ReadonlyMap<string, BankItem>): RevisionItem[] {
  return content.elements.flatMap((element): RevisionItem[] => {
    const id = itemIdOf(element);
    if (element.kind === 'heading') return [];
    if (element.kind === 'open') return [{ id, bankKey: null, theme: null, type: 'text', polarity: 'positive' }];
    if (element.kind === 'own') return [{ id, bankKey: null, theme: null, type: element.type, polarity: 'positive' }];
    const item = bank.get(element.key);
    if (!item) return [];
    return [{ id, bankKey: item.key, theme: item.theme, type: item.type, polarity: item.polarity }];
  });
}
