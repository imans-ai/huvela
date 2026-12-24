import { describe, expect, it } from 'vitest';
import { bulkItemsOf, clockState, columnsOf, dropTargets, mailtoOf, messagingOf, moveWarning, toggleAll, toggleSelected } from '../../app/areas/recruiting/candidacies/pipeline';
import type { BoardStage, CandidacyCard } from '../../app/areas/recruiting/candidacies/types';

const stages: BoardStage[] = [
  { id: 'a', kind: 'application', name: 'Inscrição', count: 1 },
  { id: 's', kind: 'screening', name: 'Triagem', count: 1 },
  { id: 'i', kind: 'interview', name: 'Entrevista', count: 0 },
  { id: 'o', kind: 'offer', name: 'Proposta', count: 0 },
];

const card = (id: string, stageId: string): CandidacyCard => ({
  id, number: 1, name: null, stageId, stageKind: null, state: 'active', outcome: null, origin: 'applied', arrivedAt: '2026-11-01T12:00:00.000Z', stageEnteredAt: '2026-11-01T12:00:00.000Z', daysInStage: 0, notInformed: false,
  flags: { onHold: false, holdSince: null, holdReason: null, holdReviewOn: null, waiting: false, waitingSince: null },
  clock: { status: 'running', elapsed: 0, expected: null, overdue: false },
  version: 1,
});

describe('the recruiting board helpers', () => {
  it('puts each card in its stage\'s column, keeping the order the server sent', () => {
    const columns = columnsOf(stages, [card('2', 's'), card('1', 'a'), card('3', 's')]);
    expect(columns.map(column => column.cards.map(item => item.id))).toEqual([['1'], ['2', '3'], [], []]);
  });

  it('offers every other stage as a drop target while the Opening takes moves', () => {
    expect(dropTargets(stages, card('1', 'a'), true)).toEqual(['s', 'i', 'o']);
    expect(dropTargets(stages, card('1', 'a'), false)).toEqual([]);
    expect(dropTargets(stages, { ...card('1', 'a'), state: 'closed' }, true)).toEqual([]);
  });

  it('says when a move goes backward or skips a stage', () => {
    expect(moveWarning(stages, 'a', 's')).toBeNull();
    expect(moveWarning(stages, 'a', 'i')).toBe('skip');
    expect(moveWarning(stages, 'i', 'a')).toBe('backward');
  });

  it('builds the links that hand a prepared Message to the recruiter\'s own app', () => {
    expect(mailtoOf('ana@email.example', 'Olá', 'Linha 1\nLinha 2')).toBe('mailto:ana%40email.example?subject=Ol%C3%A1&body=Linha%201%0ALinha%202');
    expect(mailtoOf(undefined, 'x', 'y')).toBeNull();
    expect(messagingOf('+55 00 98000-0101', 'Oi')).toBe('https://wa.me/5500980000101?text=Oi');
    expect(messagingOf('', 'Oi')).toBeNull();
  });
});

describe('the clocks and the bulk selection', () => {
  it('shows a clock as overdue, paused, within its days, without a target or unknown', () => {
    expect(clockState({ status: 'running', elapsed: 4, expected: 3, overdue: true })).toBe('overdue');
    expect(clockState({ status: 'paused', elapsed: 4, expected: 3, overdue: true })).toBe('paused');
    expect(clockState({ status: 'running', elapsed: 1, expected: 3, overdue: false })).toBe('running');
    expect(clockState({ status: 'running', elapsed: 1, expected: null, overdue: false })).toBe('no_target');
    expect(clockState({ status: 'unknown', elapsed: null, expected: 3, overdue: false })).toBe('unknown');
    expect(clockState(null)).toBeNull();
  });

  it('toggles one card or a whole stage, and sends each selected card with the version read', () => {
    expect(toggleSelected([], '1')).toEqual(['1']);
    expect(toggleSelected(['1', '2'], '1')).toEqual(['2']);
    const cards = [card('1', 'a'), { ...card('2', 's'), version: 3 }, card('3', 's')];
    expect(toggleAll(['1'], cards.slice(1))).toEqual(['1', '2', '3']);
    expect(toggleAll(['1', '2', '3'], cards.slice(1))).toEqual(['1']);
    expect(bulkItemsOf(cards, ['3', '2'])).toEqual([{ id: '2', version: 3 }, { id: '3', version: 1 }]);
  });
});
