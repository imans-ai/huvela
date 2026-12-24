/**
 * What every file of operation group `meetings` shares: the subject kinds of its records, the
 * Involvement Rule's id, its typed refusals and the audit subject of a series. Internal to the group.
 */
import { HuvelaError } from '../../../kernel/errors';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { refuse } from '../templates/common';
import type { performanceOneOnOneSeries } from './schema';

export const seriesKind = defineSubjectKind('performance_series');
export const meetingKind = defineSubjectKind('performance_meeting');
export const authorNoteKind = defineSubjectKind('performance_author_note');

/**
 * The Involvement Rule of a 1:1 Series' participants (ADR 0104): both Persons read the series they
 * are in; the outgoing manager of a series ended by a change of reporting line keeps it only for
 * the 30 days their own Author Notes stay readable.
 */
export const SERIES_PARTICIPANT_RULE = 'performance.series_participant';

/** The classes a participant reads through the Involvement Rule. */
export const SERIES_PARTICIPANT_CLASSES = ['directory', 'employment', 'performance'] as const;

/** The longest text a note, an agenda item or an action item takes. */
export const NOTE_LIMIT = 20_000;
export const ITEM_LIMIT = 1_000;

export type MeetingsSubject = 'performance_series' | 'performance_meeting' | 'performance_action_item' | 'performance_agenda_item';

export function notFound(subject: MeetingsSubject): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `performance: no ${subject}` });
}

export { refuse };

export type SeriesRow = typeof performanceOneOnOneSeries.$inferSelect;

/** The audit subject of a series: the counterpart's relationship, which places it. */
export function seriesSubject(row: Pick<SeriesRow, 'id' | 'personBId' | 'legalEntityId' | 'relationshipBId'>) {
  return { kind: seriesKind, id: row.id, personId: row.personBId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipBId };
}

/** The key that keeps one live series per pair and kind, whoever started it. */
export function pairKeyOf(a: Id, b: Id, kind: string): string {
  return `${[a, b].sort().join(':')}:${kind}`;
}

/** A trimmed text within a limit, or a refusal naming the field. */
export function textOf(value: unknown, field: string, limit: number, options: { required?: boolean } = {}): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length > limit) throw refuse('invalid_input', 'meetings.text_too_long', [field], { max: limit });
  if (text.length === 0) {
    if (options.required) throw refuse('invalid_input', 'meetings.text_required', [field]);
    return null;
  }
  return text;
}
