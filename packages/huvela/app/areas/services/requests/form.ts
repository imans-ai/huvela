/**
 * The pure logic of a Desk Service's form and thread: the text of an item in the reader's language
 * (falling back to another data locale), the form state from a draft, the answers a submit sends,
 * the required items left empty, and an answer as the reader reads it.
 */
import type { AnswerView, FormItem, LocalizedText, StoredAnswer } from './types';

const LOCALES = ['pt-br', 'en', 'es'] as const;

/** The reader's data locale: `pt-BR` and `pt` read `pt-br`. */
export function dataLocaleOf(locale: string): string {
  const lower = locale.toLowerCase();
  if (lower.startsWith('pt')) return 'pt-br';
  if (lower.startsWith('es')) return 'es';
  return 'en';
}

/** The text in the reader's locale, or in the first data locale that has one. */
export function localized(text: LocalizedText | undefined, locale: string): string {
  if (!text) return '';
  const own = text[dataLocaleOf(locale)];
  if (own) return own;
  for (const item of LOCALES) {
    const other = text[item];
    if (other) return other;
  }
  return Object.values(text).find((value): value is string => typeof value === 'string') ?? '';
}

/** The form's state: a text per text item, an option per single choice, a list per multi choice. */
export type FormState = Record<string, string | string[]>;

export function formState(form: readonly FormItem[], answers: Readonly<Record<string, StoredAnswer>> = {}): FormState {
  const state: FormState = {};
  for (const item of form) {
    const given = answers[item.id];
    if (item.type === 'multi_choice') state[item.id] = Array.isArray(given) ? [...given] : [];
    else state[item.id] = typeof given === 'string' ? given : '';
  }
  return state;
}

/** What a submit sends: only answered items, text trimmed. */
export function answersOf(form: readonly FormItem[], state: FormState): Record<string, StoredAnswer> {
  const answers: Record<string, StoredAnswer> = {};
  for (const item of form) {
    const value = state[item.id];
    if (Array.isArray(value)) {
      if (value.length > 0) answers[item.id] = [...value];
    }
    else if (typeof value === 'string' && value.trim() !== '') {
      answers[item.id] = value.trim();
    }
  }
  return answers;
}

/** The ids of required items with no answer, in form order. */
export function missingAnswers(form: readonly FormItem[], state: FormState): string[] {
  const answers = answersOf(form, state);
  return form.filter(item => item.required !== false && answers[item.id] === undefined).map(item => item.id);
}

/** An answer as the reader reads it: the text, or the chosen options' texts joined; `null` when unanswered. */
export function answerText(item: Pick<AnswerView, 'answer' | 'options'>, locale: string): string | null {
  const answer = item.answer;
  if (answer === null) return null;
  if (typeof answer === 'string') {
    const option = item.options.find(entry => entry.id === answer);
    return option ? localized(option.text, locale) : answer;
  }
  const chosen = answer.map(id => item.options.find(entry => entry.id === id)).filter(entry => entry !== undefined);
  return chosen.map(entry => localized(entry.text, locale)).join(', ');
}
