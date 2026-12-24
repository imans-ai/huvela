/**
 * Overtime Authorisations through the area's entry point and its routes: the worker asks, the line
 * manager decides in the Inbox, the request moves with the case; a manager asks for a report and
 * withdraws; the three lenses; typed errors and audit events; and the warning
 * `unauthorised_overtime` only where the parameter asks for an authorisation, never holding back
 * the time worked.
 */
import { describe, expect, it } from 'vitest';
import { overtimeAuthorisations, requestOvertime, withdrawOvertime } from '../../../server/areas/worktime';
import { unauthorisedOvertime } from '../../../server/areas/worktime/results/compute';
import overtimePost from '../../../server/api/huvela/ui/worktime/overtime.post';
import { decideCase } from '../../../server/kernel/approvals';
import type { Id } from '../../../server/kernel/ids';
import { expectAuditEvent } from '../../support';
import { day, rostersWorld } from './rosters-world';

describe('asking and deciding', () => {
  it('lets the worker ask through the route and the line manager approve in the Inbox', async () => {
    const w = await rostersWorld();
    const response = await w.rosteredSession.request(overtimePost, {
      method: 'POST',
      body: { relationshipId: w.rostered.relationshipId, from: '2026-11-16', to: '2026-11-17', maxSeconds: 3600, reason: 'Fechamento do lote' },
    });
    expect(response.status).toBe(201);
    const asked = response.body as { id: Id; state: string; approvalCaseId: Id };
    expect(asked).toMatchObject({ state: 'requested', from: '2026-11-16', to: '2026-11-17', maxSeconds: 3600 });
    await expectAuditEvent(w.t, { action: 'worktime.overtime.approved' }, () => decideCase(w.managerSession.ctx, { caseId: asked.approvalCaseId, outcome: 'approved' }));
    const mine = await overtimeAuthorisations(w.rosteredSession.ctx, { lens: 'me' });
    expect(mine).toEqual([expect.objectContaining({ id: asked.id, state: 'approved', name: null })]);
    const team = await overtimeAuthorisations(w.managerSession.ctx, { lens: 'team' });
    expect(team).toEqual([expect.objectContaining({ id: asked.id, name: expect.stringMatching(/^Rita Barros/) })]);
  });

  it('lets a manager ask for a report, not for someone they do not manage, and withdraw', async () => {
    const w = await rostersWorld();
    const asked = await expectAuditEvent(w.t, { action: 'worktime.overtime.requested' }, () => requestOvertime(w.managerSession.ctx, {
      relationshipId: w.patterned.relationshipId, from: day('2026-11-18'), to: day('2026-11-20'), maxSeconds: 7200, reason: 'Inventário',
    }));
    await expect(requestOvertime(w.managerSession.ctx, { relationshipId: w.outsider.relationshipId, from: day('2026-11-18'), to: day('2026-11-18'), maxSeconds: 3600, reason: 'Inventário' }))
      .rejects.toMatchObject({ code: 'no_access' });
    const withdrawn = await withdrawOvertime(w.managerSession.ctx, { authorisationId: asked.id }, { expectedVersion: asked.version });
    expect(withdrawn.state).toBe('withdrawn');
    await expect(withdrawOvertime(w.managerSession.ctx, { authorisationId: asked.id }, { expectedVersion: withdrawn.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'authorisation_closed' } });
    // The worker does not see the requests about a colleague; the specialist sees every one in reach.
    expect(await overtimeAuthorisations(w.rosteredSession.ctx, { lens: 'me' })).toEqual([]);
    expect((await overtimeAuthorisations(w.t.ctx, { lens: 'time' })).map(item => item.id)).toEqual([asked.id]);
  });

  it('refuses a range too long, a maximum out of bounds and a request without a reason', async () => {
    const w = await rostersWorld();
    const base = { relationshipId: w.rostered.relationshipId, from: day('2026-11-16'), to: day('2026-11-16'), maxSeconds: 3600, reason: 'Lote' };
    await expect(requestOvertime(w.rosteredSession.ctx, { ...base, to: day('2026-12-31') })).rejects.toMatchObject({ details: { rule: 'authorisation_too_long' } });
    await expect(requestOvertime(w.rosteredSession.ctx, { ...base, maxSeconds: 0 })).rejects.toMatchObject({ details: { rule: 'authorisation_seconds' } });
    await expect(requestOvertime(w.rosteredSession.ctx, { ...base, reason: ' ' })).rejects.toMatchObject({ details: { rule: 'reason_required' } });
    await expect(requestOvertime(w.rosteredSession.ctx, { ...base, to: day('2026-11-15') })).rejects.toMatchObject({ details: { rule: 'range_order' } });
  });
});

describe('unauthorised overtime', () => {
  const on = day('2026-11-16');
  const authorisation = { id: 'authorisation-1' as Id, from: day('2026-11-16'), to: day('2026-11-17'), maxSeconds: 3600 };

  it('is a warning only where the parameter asks for an authorisation', () => {
    expect(unauthorisedOvertime(on, { overtime_band_1: 1800 }, false, [])).toEqual([]);
    expect(unauthorisedOvertime(on, { overtime_band_1: 1800 }, true, [])).toEqual([expect.objectContaining({
      kind: 'unauthorised_overtime', severity: 'warning', params: { overtimeSeconds: 1800, authorisedSeconds: 0 },
    })]);
  });

  it('is covered by an approved authorisation up to its maximum, every overtime kind counted', () => {
    expect(unauthorisedOvertime(on, { overtime_band_1: 1800, overtime_band_2: 1800 }, true, [authorisation])).toEqual([]);
    const beyond = unauthorisedOvertime(on, { overtime_band_1: 3600, overtime_band_2: 600 }, true, [authorisation]);
    expect(beyond).toEqual([expect.objectContaining({ params: { overtimeSeconds: 4200, authorisedSeconds: 3600 }, fingerprint: 'authorisation:authorisation-1,overtime:4200' })]);
    expect(unauthorisedOvertime(day('2026-11-18'), { overtime_band_1: 600 }, true, [authorisation])).toHaveLength(1);
  });
});
