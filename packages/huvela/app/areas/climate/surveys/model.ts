/**
 * The types the Survey screens read (they mirror the routes under `/api/huvela/ui/climate/`) and
 * the editor's pure helpers. No Nuxt or Vue runtime import.
 */

export type LocalizedText = Readonly<Record<string, string>>;

export const SURVEY_KINDS = ['climate', 'pulse', 'enps', 'journey', 'custom'] as const;
export type SurveyKind = (typeof SURVEY_KINDS)[number];
export type SurveyState = 'draft' | 'published' | 'archived';
export const SURVEY_LOCALES = ['pt-br', 'en', 'es'] as const;
export const TEMPLATE_KEYS = ['general_climate', 'pulse', 'enps', 'onboarding', 'exit', 'mood'] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];
export const OPEN_QUESTION_LENGTH = 1000;
export const MAX_OPEN_QUESTIONS = 3;

export interface ChoiceOption {
  readonly id: string;
  readonly text: LocalizedText;
}

export type SurveyElement
  = | { readonly kind: 'bank'; readonly key: string }
    | { readonly kind: 'heading'; readonly id: string; readonly text: LocalizedText }
    | { readonly kind: 'open'; readonly id: string; readonly text: LocalizedText; readonly commentFor?: string | null }
    | { readonly kind: 'own'; readonly id: string; readonly type: 'scale' | 'single_choice' | 'multi_choice'; readonly text: LocalizedText; readonly options?: readonly ChoiceOption[] };

export interface SurveyContent {
  readonly title: LocalizedText;
  readonly purpose: LocalizedText;
  readonly locales: readonly (typeof SURVEY_LOCALES)[number][];
  readonly elements: readonly SurveyElement[];
}

export interface ContentIssue {
  readonly path: readonly (string | number)[];
  readonly code: string;
}

export interface SurveyView {
  readonly suggestionBox?: boolean;
  readonly id: string;
  readonly kind: SurveyKind;
  readonly state: SurveyState;
  readonly template: string | null;
  readonly content: SurveyContent;
  readonly minutes: number;
  readonly changed: boolean;
  readonly latest: { readonly number: number; readonly minutes: number; readonly publishedAt: string } | null;
  readonly issues: readonly ContentIssue[];
  readonly version: number;
}

export interface SurveyListItem {
  readonly id: string;
  readonly kind: SurveyKind;
  readonly state: SurveyState;
  readonly title: LocalizedText;
  readonly minutes: number;
  readonly latestRevision: number | null;
  readonly changed: boolean;
}

export interface BankItemView {
  readonly key: string;
  readonly theme: string;
  readonly type: 'scale' | 'nps' | 'single_choice' | 'multi_choice';
  readonly polarity: 'positive' | 'negative';
  readonly text: LocalizedText;
  readonly options: readonly ChoiceOption[];
  readonly active: boolean;
  readonly origin: 'shipped' | 'organization';
  readonly themeName: LocalizedText | null;
  readonly revision: number;
  readonly version?: number | null;
}

export interface SurveyTemplate {
  readonly key: TemplateKey;
  readonly kind: SurveyKind;
  readonly labelKey: string;
  readonly content: SurveyContent;
  readonly minutes: number;
  readonly noteKey: string;
  /** Notes the countries of the Organization's Legal Entities add (in Brazil, NR-1). */
  readonly countryNoteKeys: readonly string[];
}

/** A text in the reader's locale, else Portuguese, else the first there is. */
export function localized(text: LocalizedText | null | undefined, locale: string): string {
  if (!text) return '';
  return text[locale] || text['pt-br'] || Object.values(text).find(Boolean) || '';
}

/** The estimated minutes of a working copy, as the server computes them. */
export function estimatedMinutes(elements: readonly SurveyElement[]): number {
  const closed = elements.filter(element => element.kind === 'bank' || element.kind === 'own').length;
  const open = elements.filter(element => element.kind === 'open').length;
  return Math.ceil((12 * closed + 60 * open) / 60);
}

/** The engine item id of an element, as the server derives it (`b_<theme>_<n>`, `x_<id>`). */
export function itemIdOf(element: SurveyElement): string {
  if (element.kind === 'bank') return `b_${element.key.replace(/^bank\./, '').replaceAll('.', '_')}`;
  return `x_${element.id}`;
}

/** The list with the element at `index` moved one place up (`-1`) or down (`1`); unchanged at an end. */
export function moveElement<T>(list: readonly T[], index: number, step: -1 | 1): T[] {
  const target = index + step;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list];
  const copy = [...list];
  const [moved] = copy.splice(index, 1);
  copy.splice(target, 0, moved as T);
  return copy;
}

/** A fresh element id of a kind (`open_2`), unused by the list. */
export function nextElementId(elements: readonly SurveyElement[], prefix: string): string {
  const used = new Set(elements.flatMap(element => (element.kind === 'bank' ? [] : [element.id])));
  let n = 1;
  while (used.has(`${prefix}_${n}`)) n += 1;
  return `${prefix}_${n}`;
}

/** The bank keys not yet in the Survey, grouped by Theme in the bank's order. */
export function availableByTheme(bank: readonly BankItemView[], elements: readonly SurveyElement[]): { theme: string; items: BankItemView[] }[] {
  const used = new Set(elements.flatMap(element => (element.kind === 'bank' ? [element.key] : [])));
  const groups: { theme: string; items: BankItemView[] }[] = [];
  for (const item of bank) {
    if (!item.active || used.has(item.key)) continue;
    const group = groups.find(entry => entry.theme === item.theme);
    if (group) group.items.push(item);
    else groups.push({ theme: item.theme, items: [item] });
  }
  return groups;
}
