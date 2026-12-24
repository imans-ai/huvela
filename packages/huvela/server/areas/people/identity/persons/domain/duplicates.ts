/**
 * Duplicate candidates: Persons that may be the same human as a Person or a draft, proposed for
 * review and never merged or refused automatically. Pure.
 *
 * Signals: the name with the birth date, the e-mail, the phone. A candidate carries only what a
 * reviewer needs to compare (the other Person's id, everyday name and birth date, which signals
 * matched and a score), never the e-mail or phone it matched on, so looking for duplicates is not a
 * way to look people up.
 */
import { LocalDate } from '../../../../../kernel/time';
import { foldText } from './names';

/** What is compared about a Person or a draft. */
export interface MatchProbe {
  /** The formal name: the social name when there is one, else the legal name. */
  readonly formalName: string | null;
  readonly birthDate: LocalDate | null;
  readonly emails: readonly string[];
  readonly phones: readonly string[];
}

/** A Person that might match, as the query gathers it. */
export interface MatchSubject extends MatchProbe {
  readonly personId: string;
  /** Shown to the reviewer. */
  readonly everydayName: string;
}

export type MatchReason = 'name_and_birth_date' | 'email' | 'phone';

/** A proposal: only the comparison fields. */
export interface DuplicateCandidate {
  readonly personId: string;
  readonly everydayName: string;
  readonly birthDate: LocalDate | null;
  readonly reasons: readonly MatchReason[];
  /** From 0 to 1, rounded to two places. */
  readonly score: number;
}

/** Below this similarity two names with the same birth date are not proposed. */
export const NAME_THRESHOLD = 0.7;

const tokens = (name: string): string[] => foldText(name).split(' ').filter(token => token.length > 1);

/** Edit distance, for names typed slightly differently (`Cristina` and `Christina`). */
function distance(a: string, b: string): number {
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0]!;
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = previous[j]!;
      previous[j] = Math.min(above + 1, previous[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return previous[b.length]!;
}

const tokenSimilarity = (a: string, b: string) => 1 - distance(a, b) / Math.max(a.length, b.length, 1);

/**
 * How alike two names are, from 0 to 1: each word of the shorter name is paired with its closest
 * word of the longer one, so order, accents and one middle name do not hide a match.
 */
export function nameSimilarity(a: string, b: string): number {
  const left = tokens(a);
  const right = tokens(b);
  if (left.length === 0 || right.length === 0) return 0;
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  const best = short.map(word => Math.max(...long.map(other => tokenSimilarity(word, other))));
  const coverage = short.length / long.length;
  const average = best.reduce((sum, value) => sum + value, 0) / best.length;
  return average * (0.75 + 0.25 * coverage);
}

const email = (value: string) => value.trim().toLocaleLowerCase('en');
/** The last ten digits, so country and area prefixes written differently still match. */
const phone = (value: string) => value.replace(/\D/g, '').slice(-10);

/** The proposals for a probe among subjects, best first. The probe's own Person is never proposed. */
export function duplicateCandidates(probe: MatchProbe & { readonly personId?: string | null }, subjects: readonly MatchSubject[]): DuplicateCandidate[] {
  const emails = new Set(probe.emails.map(email).filter(value => value.length > 0));
  const phones = new Set(probe.phones.map(phone).filter(value => value.length >= 8));
  const found: DuplicateCandidate[] = [];
  for (const subject of subjects) {
    if (probe.personId && subject.personId === probe.personId) continue;
    const reasons: MatchReason[] = [];
    let score = 0;
    const sameBirth = probe.birthDate !== null && subject.birthDate !== null && LocalDate.compare(probe.birthDate, subject.birthDate) === 0;
    if (sameBirth && probe.formalName && subject.formalName) {
      const similarity = nameSimilarity(probe.formalName, subject.formalName);
      if (similarity >= NAME_THRESHOLD) {
        reasons.push('name_and_birth_date');
        score = Math.max(score, 0.5 + 0.5 * similarity);
      }
    }
    if (subject.emails.some(value => emails.has(email(value)))) {
      reasons.push('email');
      score = Math.max(score, 0.9);
    }
    if (subject.phones.some(value => phones.has(phone(value)))) {
      reasons.push('phone');
      score = Math.max(score, 0.7);
    }
    if (reasons.length === 0) continue;
    const combined = Math.min(1, score + 0.05 * (reasons.length - 1));
    found.push({
      personId: subject.personId,
      everydayName: subject.everydayName,
      birthDate: subject.birthDate,
      reasons,
      score: Math.round(combined * 100) / 100,
    });
  }
  return found.sort((a, b) => b.score - a.score || a.everydayName.localeCompare(b.everydayName));
}
