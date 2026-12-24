/**
 * Pure helpers of the pipeline screens: the board's columns, the targets a picked-up card may be
 * dropped on (the server's guards still decide), a candidate's label while the identity is hidden,
 * the link that hands a prepared Message to the recruiter's own mail or messaging app, the state a
 * stage clock is shown in, and the selection a bulk action applies to.
 */
import { type BoardStage, type CandidacyCard, MAX_BULK_ITEMS, type StageClock } from './types';

export interface BoardColumn {
  readonly stage: BoardStage;
  /** In order of arrival, as the server sent them (never by a score). */
  readonly cards: readonly CandidacyCard[];
}

/** The board's columns, one per live stage in order, each with its active cards. */
export function columnsOf(stages: readonly BoardStage[], cards: readonly CandidacyCard[]): BoardColumn[] {
  return stages.map(stage => ({ stage, cards: cards.filter(card => card.stageId === stage.id) }));
}

/**
 * The stages a card may be dropped on: any other live stage while the Opening takes moves. The
 * `offer` stage stays a target and the move form says why the server refuses it without a Decision.
 */
export function dropTargets(stages: readonly BoardStage[], card: Pick<CandidacyCard, 'stageId' | 'state'>, takesMoves: boolean): string[] {
  if (card.state !== 'active' || !takesMoves) return [];
  return stages.filter(stage => stage.id !== card.stageId).map(stage => stage.id);
}

/** Whether a move from one stage to another goes backward or skips a stage (the server warns too). */
export function moveWarning(stages: readonly Pick<BoardStage, 'id'>[], fromId: string, toId: string): 'backward' | 'skip' | null {
  const from = stages.findIndex(stage => stage.id === fromId);
  const to = stages.findIndex(stage => stage.id === toId);
  if (from === -1 || to === -1) return null;
  if (to < from) return 'backward';
  if (to > from + 1) return 'skip';
  return null;
}

/** A `mailto:` link with the subject and body filled; `null` without an address. */
export function mailtoOf(address: string | undefined, subject: string, body: string): string | null {
  if (!address) return null;
  return `mailto:${encodeURIComponent(address)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** A messaging link (`https://wa.me/<digits>?text=`) for a phone, `null` without one. */
export function messagingOf(phone: string | undefined, body: string): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length < 8) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(body)}`;
}

/** How a stage clock is shown: past its expected days, paused by a flag, within them, or without a target. */
export function clockState(clock: StageClock | null): 'overdue' | 'paused' | 'running' | 'no_target' | 'unknown' | null {
  if (clock === null) return null;
  if (clock.status === 'unknown') return 'unknown';
  if (clock.status === 'paused') return 'paused';
  if (clock.expected === null) return 'no_target';
  return clock.overdue ? 'overdue' : 'running';
}

/** The selection with one Candidacy added or removed; never more than a bulk call takes. */
export function toggleSelected(selected: readonly string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter(item => item !== id);
  if (selected.length >= MAX_BULK_ITEMS) return [...selected];
  return [...selected, id];
}

/** Selects every given card, or clears them when all are already selected. */
export function toggleAll(selected: readonly string[], cards: readonly Pick<CandidacyCard, 'id'>[]): string[] {
  const ids = cards.map(card => card.id);
  if (ids.length > 0 && ids.every(id => selected.includes(id))) return selected.filter(id => !ids.includes(id));
  return [...new Set([...selected, ...ids])].slice(0, MAX_BULK_ITEMS);
}

/** The items of a bulk call: the selected cards, each with the version the screen read, in the board's order. */
export function bulkItemsOf(cards: readonly Pick<CandidacyCard, 'id' | 'version'>[], selected: readonly string[]): { id: string; version: number }[] {
  return cards.filter(card => selected.includes(card.id)).map(card => ({ id: card.id, version: card.version }));
}
