/**
 * The pure rules of a review form on the client: which comment an answer now asks for, what is
 * still missing, how far the rater is, and the answers to send. Pure; tested by
 * `test/client/performance-form.test.ts`. The server checks the same rules again on submission.
 */
import type { AnswerValue, Answers, FormItem, FormSection, FormView, LocalizedText } from './types';

export const NOT_APPLICABLE = 'not_applicable';

/** The text in the reader's locale, else Portuguese, else the first one. */
export function localized(text: LocalizedText | null | undefined, locale: string): string {
  if (!text) return '';
  return text[locale] ?? text['pt-br'] ?? Object.values(text)[0] ?? '';
}

const isText = (value: AnswerValue | undefined): value is string => typeof value === 'string' && value.trim() !== '' && value !== NOT_APPLICABLE;

/** Whether a rating's answer now asks for its comment (answered at or below the item's point). */
export function commentRequired(item: FormItem, answers: Answers): boolean {
  if (!item.comment) return false;
  const value = answers[item.id];
  return typeof value === 'number' && value <= item.comment.atOrBelow;
}

/** Whether one item is answered as the server will require it. */
export function itemAnswered(item: FormItem, answers: Answers): boolean {
  const value = answers[item.id];
  if (item.kind === 'comment') return !item.required || isText(value);
  if (value === NOT_APPLICABLE) return item.allowNotApplicable;
  if (typeof value !== 'number') return false;
  return !commentRequired(item, answers) || isText(answers[item.comment!.itemId]);
}

/** The items of a section still missing an answer, in order. */
export function missingIn(section: FormSection, answers: Answers): FormItem[] {
  return section.items.filter(item => !itemAnswered(item, answers));
}

/** Every item still missing an answer, in form order. */
export function missingItems(form: FormView, answers: Answers): FormItem[] {
  return form.sections.flatMap(section => missingIn(section, answers));
}

/** The progress mark: answered items over the items that need an answer. */
export function progressOf(form: FormView, answers: Answers): { readonly done: number; readonly total: number } {
  const counted = form.sections.flatMap(section => section.items).filter(item => item.kind === 'rating' || item.required);
  return { done: counted.filter(item => itemAnswered(item, answers)).length, total: counted.length };
}

/**
 * The answers to send: every item of the form, a comment only when it was asked for or written, and
 * nothing for an item the form does not have.
 */
export function answersToSend(form: FormView, answers: Answers): Record<string, AnswerValue> {
  const sent: Record<string, AnswerValue> = {};
  for (const item of form.sections.flatMap(section => section.items)) {
    const value = answers[item.id];
    if (value !== undefined && value !== null && value !== '') sent[item.id] = value;
    if (item.comment) {
      const comment = answers[item.comment.itemId];
      if (isText(comment)) sent[item.comment.itemId] = comment.trim();
    }
  }
  return sent;
}
