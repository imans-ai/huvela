/**
 * How the recognition screens name things, and the dates they ask for. Pure; the components pass
 * `t` and the locale.
 */
import type { CompanyValue, Labels, PersonRef, RecognitionCard } from './types';

type Translate = (key: string, params?: Record<string, unknown>) => string;

/** A label the Organization wrote, in the reader's locale, then its language, then any. */
export function labelIn(labels: Labels | null, locale: string): string | null {
  const entries = Object.entries(labels ?? {}).filter(([, text]) => text.trim() !== '');
  if (entries.length === 0) return null;
  const wanted = locale.toLowerCase();
  const language = wanted.split('-')[0];
  const exact = entries.find(([key]) => key.toLowerCase() === wanted);
  const same = entries.find(([key]) => key.toLowerCase().split('-')[0] === language);
  return (exact ?? same ?? entries[0])![1];
}

/** A Company Value's name as the reader sees it. */
export function valueName(value: Pick<CompanyValue, 'code' | 'labels' | 'labelKey'>, locale: string, t: Translate): string {
  return labelIn(value.labels, locale) ?? (value.labelKey ? t(value.labelKey) : value.code);
}

/** A person's name, or "a colleague" under a Visibility Restriction. */
export function personName(person: PersonRef, t: Translate): string {
  return person.name ?? t('huvela.recognition.card.colleague');
}

/** "Ana, Bia and Caio", in the reader's language. */
export function namesOf(people: readonly PersonRef[], t: Translate, locale: string): string {
  const names = people.map(person => personName(person, t));
  return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(names);
}

/** The Monday and Sunday of the week a local date falls in, as `YYYY-MM-DD`. */
export function weekAround(today: Date): { from: string; to: string } {
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const offset = (day.getDay() + 6) % 7;
  const monday = new Date(day.getFullYear(), day.getMonth(), day.getDate() - offset);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const text = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return { from: text(monday), to: text(sunday) };
}

/** What the viewer may do with a card. */
export function cardActions(card: RecognitionCard): { answer: boolean; hide: boolean; withdraw: boolean; report: boolean } {
  return {
    answer: card.role === 'recipient' && card.myPart === 'pending',
    hide: card.role === 'recipient',
    withdraw: card.role === 'author',
    report: card.role !== 'author',
  };
}

/** Appends a later wall page, dropping cards already shown. */
export function appendCards(shown: readonly RecognitionCard[], next: readonly RecognitionCard[]): RecognitionCard[] {
  const seen = new Set(shown.map(card => card.id));
  return [...shown, ...next.filter(card => !seen.has(card.id))];
}

/** A day as its weekday, day and month, never the year (a birthday's year is never shown). */
export function dayAndMonth(day: string, locale: string): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(Date.UTC(year, month - 1, date));
}
