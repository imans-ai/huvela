/**
 * What a Goal Update may carry, checked before anything is written. Pure.
 *
 * - The status is `on_track`, `at_risk` or `off_track`; the note has three optional parts
 *   (progress, obstacles in the work, next steps); evidence is plain links, never fetched.
 * - A Reading is for an active Key Result whose source is `update`: a decimal value for `number`,
 *   `percentage` and `currency` lines, the milestones done for a `milestone` line, done or not for
 *   a `binary` line. One Reading per line.
 * - What the author may put in depends on why they may write (`UpdateRights`): the owner or the
 *   Accountable puts in everything; someone recording for them puts in Readings, the note and
 *   evidence, and the status only where the cycle allows it; a Reporter puts in Readings of their
 *   own lines only.
 * - An update with nothing in it is refused.
 */
import type { KeyResultKind, KeyResultSource, KeyResultState, Milestone } from '../../plans/domain/model';

export const DECLARED_STATUSES = ['on_track', 'at_risk', 'off_track'] as const;
export type DeclaredStatus = (typeof DECLARED_STATUSES)[number];

export const NOTE_MAX = 2000;
export const LINK_MAX = 500;
export const LABEL_MAX = 120;
export const MAX_LINKS = 5;
export const REASON_MAX = 1000;

export interface NoteInput {
  readonly progress?: string | null;
  readonly obstacles?: string | null;
  readonly nextSteps?: string | null;
}

export interface ReadingInput {
  readonly keyResultId: string;
  readonly value?: string | null;
  readonly milestonesDone?: readonly string[] | null;
  readonly done?: boolean | null;
}

export interface EvidenceInput {
  readonly url: string;
  readonly label?: string | null;
}

export interface UpdateContent {
  readonly status?: DeclaredStatus | null;
  readonly note?: NoteInput | null;
  readonly readings?: readonly ReadingInput[] | null;
  readonly evidence?: readonly EvidenceInput[] | null;
}

/** A Key Result line as the check reads it. */
export interface UpdateLine {
  readonly id: string;
  readonly kind: KeyResultKind;
  readonly source: KeyResultSource;
  readonly state: KeyResultState;
  readonly milestones: readonly Milestone[];
  /** Whether the author is this line's Reporter. */
  readonly reportedByAuthor: boolean;
}

/** Why the author may write: as the owner (or Accountable), for them, or as a Reporter. */
export type UpdateRights
  = | { readonly as: 'owner' }
    | { readonly as: 'on_behalf'; readonly mayDeclareStatus: boolean }
    | { readonly as: 'reporter' };

export interface CheckedReading {
  readonly keyResultId: string;
  readonly value: string | null;
  readonly milestonesDone: readonly string[] | null;
  readonly done: boolean | null;
}

export interface CheckedUpdate {
  readonly status: DeclaredStatus | null;
  readonly note: { readonly progress: string | null; readonly obstacles: string | null; readonly nextSteps: string | null };
  readonly readings: readonly CheckedReading[];
  readonly evidence: readonly { readonly url: string; readonly label: string | null }[];
}

export interface UpdateProblem {
  readonly path: readonly (string | number)[];
  readonly rule: string;
}

const DECIMAL = /^-?\d{1,15}(\.\d{1,6})?$/;
const URL = /^https?:\/\/\S+$/i;

const text = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim() ?? '';
  return trimmed.length === 0 ? null : trimmed;
};

/** The checked update, or the problems naming each refused field. */
export function checkUpdate(input: UpdateContent, lines: readonly UpdateLine[], rights: UpdateRights): { update: CheckedUpdate | null; problems: UpdateProblem[] } {
  const problems: UpdateProblem[] = [];
  const status = input.status ?? null;
  if (status !== null) {
    if (!(DECLARED_STATUSES as readonly string[]).includes(status)) problems.push({ path: ['status'], rule: 'unknown_status' });
    else if (rights.as === 'reporter' || (rights.as === 'on_behalf' && !rights.mayDeclareStatus)) problems.push({ path: ['status'], rule: 'status_not_yours' });
  }

  const note = { progress: text(input.note?.progress), obstacles: text(input.note?.obstacles), nextSteps: text(input.note?.nextSteps) };
  for (const part of ['progress', 'obstacles', 'nextSteps'] as const) {
    const value = note[part];
    if (value === null) continue;
    if (value.length > NOTE_MAX) problems.push({ path: ['note', part], rule: 'note_too_long' });
    if (rights.as === 'reporter') problems.push({ path: ['note', part], rule: 'note_not_yours' });
  }

  const readings: CheckedReading[] = [];
  const seen = new Set<string>();
  for (const [index, reading] of (input.readings ?? []).entries()) {
    const at = (field: string) => ['readings', index, field];
    const line = lines.find(item => item.id === reading.keyResultId);
    if (!line) {
      problems.push({ path: at('keyResultId'), rule: 'unknown_key_result' });
      continue;
    }
    if (seen.has(line.id)) {
      problems.push({ path: at('keyResultId'), rule: 'duplicate_reading' });
      continue;
    }
    seen.add(line.id);
    if (line.state !== 'active' || line.source !== 'update') {
      problems.push({ path: at('keyResultId'), rule: 'key_result_not_open' });
      continue;
    }
    if (rights.as === 'reporter' && !line.reportedByAuthor) {
      problems.push({ path: at('keyResultId'), rule: 'not_your_key_result' });
      continue;
    }
    if (line.kind === 'binary') {
      if (typeof reading.done !== 'boolean') problems.push({ path: at('done'), rule: 'reading_done_required' });
      else readings.push({ keyResultId: line.id, value: null, milestonesDone: null, done: reading.done });
      continue;
    }
    if (line.kind === 'milestone') {
      const done = reading.milestonesDone ?? null;
      const known = new Set(line.milestones.map(item => item.id));
      if (done === null) problems.push({ path: at('milestonesDone'), rule: 'reading_milestones_required' });
      else if (done.some(id => !known.has(id)) || new Set(done).size !== done.length) problems.push({ path: at('milestonesDone'), rule: 'unknown_milestone' });
      else readings.push({ keyResultId: line.id, value: null, milestonesDone: [...done], done: null });
      continue;
    }
    const value = reading.value?.trim() ?? '';
    if (!DECIMAL.test(value)) problems.push({ path: at('value'), rule: 'reading_value' });
    else readings.push({ keyResultId: line.id, value, milestonesDone: null, done: null });
  }

  const evidence: { url: string; label: string | null }[] = [];
  const links = input.evidence ?? [];
  if (links.length > MAX_LINKS) problems.push({ path: ['evidence'], rule: 'too_many_links' });
  for (const [index, link] of links.slice(0, MAX_LINKS).entries()) {
    const url = link.url.trim();
    const label = text(link.label);
    if (rights.as === 'reporter') {
      problems.push({ path: ['evidence', index, 'url'], rule: 'evidence_not_yours' });
      continue;
    }
    if (!URL.test(url) || url.length > LINK_MAX) problems.push({ path: ['evidence', index, 'url'], rule: 'evidence_link' });
    else if (label !== null && label.length > LABEL_MAX) problems.push({ path: ['evidence', index, 'label'], rule: 'evidence_label' });
    else evidence.push({ url, label });
  }

  const empty = status === null && readings.length === 0 && note.progress === null && note.obstacles === null && note.nextSteps === null && evidence.length === 0;
  if (problems.length === 0 && empty) problems.push({ path: ['status'], rule: 'empty_update' });
  return problems.length > 0 ? { update: null, problems } : { update: { status, note, readings, evidence }, problems };
}
