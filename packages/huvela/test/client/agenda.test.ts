/**
 * The pure part of the DP calendar screens: the timing badge (label, icon and colour, never colour
 * alone; a mark never paints an item green), a reference source, the list groups, the month grid,
 * month arithmetic and the bodies the forms send.
 */
import { describe, expect, it } from 'vitest';
import {
  type AgendaItemView, isReference, listGroups, markFormInput, markFormSchema, markFormState, monthBounds, monthGrid, organizationItemFormInput,
  organizationItemFormState, responsibilityFormInput, responsibilityFormState, shiftMonth, timingBadge,
} from '../../app/kernel/agenda/types';

const item = (key: string, due: string, extra: Partial<AgendaItemView> = {}): AgendaItemView => ({
  id: key,
  key,
  family: 'fgts',
  familyLabelKey: 'huvela.pack.br.agenda.families.fgts',
  kind: 'deadline',
  sourceCode: 'br.statutory_calendar',
  authoritative: false,
  restricted: false,
  titleKey: 'huvela.pack.br.agenda.deadlines.fgts_monthly.title',
  params: {},
  legalEntityId: 'le-1',
  legalEntityName: 'Alfa',
  establishmentId: null,
  due,
  week: due,
  window: null,
  explanation: null,
  completion: 'open',
  timing: 'upcoming',
  evidence: null,
  mark: null,
  history: null,
  link: null,
  count: null,
  statutory: true,
  responsible: { token: 'unassigned', holder: null, personName: null, nobodyInHuvela: true },
  organizationItemId: null,
  markable: true,
  ...extra,
});

describe('agenda screens', () => {
  it('gives every timing a label key and an icon, and keeps an item closed by a mark neutral', () => {
    for (const timing of ['upcoming', 'due_soon', 'overdue', 'missed', 'closed'] as const) {
      expect(timingBadge(timing).icon).toMatch(/^i-lucide-/);
    }
    expect(timingBadge('closed')).toMatchObject({ key: 'closed', color: 'success' });
    expect(timingBadge('closed', 'mark')).toMatchObject({ key: 'closed_marked', color: 'neutral' });
    expect(timingBadge('overdue').icon).not.toBe(timingBadge('missed').icon);
  });

  it('labels an item of a non-authoritative source as a reference, never an Organization item or an owner item', () => {
    expect(isReference(item('a', '2026-11-19'))).toBe(true);
    expect(isReference(item('a', '2026-11-19', { authoritative: true }))).toBe(false);
    expect(isReference(item('a', '2026-11-19', { organizationItemId: 'org-1' }))).toBe(false);
  });

  it('groups the late items first, then one group per week in order', () => {
    const groups = listGroups([
      item('late', '2026-11-05', { timing: 'overdue' }),
      item('a', '2026-11-17', { week: '2026-11-16', timing: 'due_soon' }),
      item('b', '2026-11-18', { week: '2026-11-16', timing: 'due_soon' }),
      item('c', '2026-11-24', { week: '2026-11-23' }),
    ]);
    expect(groups.map(group => [group.key, group.items.map(entry => entry.key)])).toEqual([
      ['late', ['late']],
      ['2026-11-16', ['a', 'b']],
      ['2026-11-23', ['c']],
    ]);
  });

  it('lays a month out in weeks from Monday with the items on their day', () => {
    const weeks = monthGrid('2026-11', [item('a', '2026-11-19')]);
    // 1 November 2026 is a Sunday: six blanks before it.
    expect(weeks[0]?.slice(0, 7).map(cell => cell.date)).toEqual([null, null, null, null, null, null, '2026-11-01']);
    expect(weeks.every(week => week.length === 7)).toBe(true);
    expect(weeks.flat().find(cell => cell.date === '2026-11-19')?.items.map(entry => entry.key)).toEqual(['a']);
    expect(monthBounds('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });

  it('sends a mark with a link as evidence, and refuses done without a note or a link and waived without a reason', () => {
    const state = { ...markFormState(), linkUrl: ' https://example.org/recibo ' };
    expect(markFormInput(state, item('k', '2026-11-19'), 'Comprovante')).toMatchObject({
      key: 'k', due: '2026-11-19', completion: 'done', evidence: { kind: 'link', url: 'https://example.org/recibo', label: 'Comprovante' }, note: null,
    });
    expect(markFormSchema.safeParse(markFormState()).success).toBe(false);
    expect(markFormSchema.safeParse({ ...markFormState(), completion: 'waived' }).success).toBe(false);
    expect(markFormSchema.safeParse({ ...markFormState(), completion: 'waived', note: 'Sem movimento' }).success).toBe(true);
  });

  it('sends the holder a responsibility form names, and the schedule of an Organization item', () => {
    const state = { ...responsibilityFormState(null, '2026-11-14'), kind: 'external' as const, external: ' Escritório ' };
    expect(responsibilityFormInput(state, { legalEntityId: 'le-1', family: 'taxes' })).toEqual({
      legalEntityId: 'le-1', family: 'taxes', from: '2026-11-14', holder: { kind: 'external', name: 'Escritório' }, reason: null,
    });
    const monthly = { ...organizationItemFormState(null, '2026-11-14'), title: 'Enviar insumos', scheduleKind: 'monthly' as const };
    expect(organizationItemFormInput(monthly, { id: null, legalEntityId: 'le-1' })).toMatchObject({
      title: 'Enviar insumos',
      family: 'organization',
      schedule: { kind: 'monthly', rule: { kind: 'relative', amount: 5, unit: 'business_days', direction: 'after', dayKind: 'labour' } },
      responsible: null,
      activeTo: null,
    });
  });
});
