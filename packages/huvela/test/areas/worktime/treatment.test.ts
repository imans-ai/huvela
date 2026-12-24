/**
 * The `treatment` group of `worktime` through the area's entry point: the worker's request to the
 * line manager, the manager's to a time specialist, HR applying at once except a `disregard`, which
 * a second holder decides; a request whose day changed becomes `needs_revision`; superseding and
 * withdrawing; Declared Time; a Contest and its written answer; bulk Justifications; the applied
 * treatment in the Day Result; every applied write reported to its Watched Stream; typed errors and
 * audit events.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  adjustmentContext, answerContest, contest, declareTime, decideTreatment, justifyInBulk, myTreatments, reportDay, requestTreatment, teamTreatmentQueue,
  treatmentRequests, withdrawTreatment,
} from '../../../server/areas/worktime';
import { worktimeTreatmentOperation } from '../../../server/areas/worktime/treatment/schema';
import { decideCase, pendingApprovals } from '../../../server/kernel/approvals';
import { deterministicId } from '../../../server/kernel/ids';
import { definePeriodOwner } from '../../../server/kernel/periods';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { expectAuditEvent, testLegalEntities } from '../../support';
import { punchAt, settle, sp } from './results-world';
import { type TreatmentWorld, treatmentWorld } from './treatment-world';

const day = (text: string) => LocalDate.parse(text);
const SAO_PAULO = TimeZone.parse('America/Sao_Paulo');
const MONDAY = '2026-11-09';
const TUESDAY = '2026-11-10';
const WEDNESDAY = '2026-11-11';

/** A day with a forgotten exit: in, out for lunch, back, and nothing at the end. */
const forgottenExit = (w: TreatmentWorld, date: string) => punchAt(w, sp(date, '08:00'), sp(date, '12:00'), sp(date, '13:00'));
const officeDay = (w: TreatmentWorld, date: string, entry = '08:00', exit = '17:00') => punchAt(w, sp(date, entry), sp(date, '12:00'), sp(date, '13:00'), sp(date, exit));

const includeExit = (date: string, time = '17:00') => ({ kind: 'include' as const, instant: sp(date, time), timeZone: SAO_PAULO, direction: 'out' as const, reasonCode: 'forgot_to_punch' });

/** The report's day as the manager sees it. */
const viewOf = (w: TreatmentWorld, date: string) => reportDay(w.managerSession.ctx, { relationshipId: w.report.relationshipId, date: day(date) });
const kindsOn = async (w: TreatmentWorld, date: string) => (await viewOf(w, date)).findings.map(item => item.kind);

async function rejects(act: Promise<unknown>, code: string, rule?: string) {
  const error = await act.then(() => null, (failure: unknown) => failure);
  expect(error, 'the command should have been refused').toMatchObject({ code });
  if (rule) expect((error as { details?: { rule?: string } }).details?.rule).toBe(rule);
}

/** The worker asks to include the forgotten exit of a day. */
const askForExit = (w: TreatmentWorld, date: string, time = '17:00') => requestTreatment(w.reportSession.ctx, {
  relationshipId: w.report.relationshipId,
  day: day(date),
  operations: [includeExit(date, time)],
  justifications: [],
  reason: 'Esqueci de marcar a saída.',
});

describe('a worker\'s request', () => {
  it('goes to the line manager, waits as a finding, and once approved the Day Result counts the included exit', async () => {
    const w = await treatmentWorld();
    await forgottenExit(w, TUESDAY);
    await settle(w);
    expect(await kindsOn(w, TUESDAY)).toContain('odd_marks');

    const asked = await expectAuditEvent(w.t, {
      action: 'worktime.treatment.requested',
      subject: { kind: 'worktime_treatment_request', personId: w.report.personId },
    }, () => askForExit(w, TUESDAY));
    expect(asked).toMatchObject({ state: 'requested', origin: 'worker', operationalDay: TUESDAY, operations: [{ kind: 'include', direction: 'out' }] });
    expect(asked.approvalCaseId).not.toBeNull();
    expect(await kindsOn(w, TUESDAY)).toContain('pending_treatment');

    // The manager's queue holds it; the worker cannot decide their own request.
    const queue = await teamTreatmentQueue(w.managerSession.ctx, {});
    expect(queue.requests.map(item => item.id)).toEqual([asked.id]);
    expect(queue.requests[0]).toMatchObject({ personId: w.report.personId, requesterName: expect.any(String) });
    await rejects(decideCase(w.reportSession.ctx, { caseId: asked.approvalCaseId!, outcome: 'approved' }), 'no_access');

    const decided = await expectAuditEvent(w.t, {
      action: 'worktime.treatment.approved',
      subject: { kind: 'worktime_treatment_request', id: asked.id },
    }, () => decideTreatment(w.managerSession.ctx, { requestId: asked.id, outcome: 'approve' }));
    expect(decided).toMatchObject({ state: 'applied' });
    await settle(w);
    const view = await viewOf(w, TUESDAY);
    expect(view.findings.map(item => item.kind)).not.toContain('odd_marks');
    expect(view.findings.map(item => item.kind)).not.toContain('pending_treatment');
    expect(view.quantities).toMatchObject({ regular: 8 * 3600 });
    expect(view.marks.find(mark => mark.source === 'included')).toMatchObject({ direction: 'out' });

    // The applied operation is evidence: it is never changed again.
    const [operation] = await w.t.db.select().from(worktimeTreatmentOperation).where(eq(worktimeTreatmentOperation.requestId, asked.id));
    await expect(w.t.db.update(worktimeTreatmentOperation).set({ note: 'outra' }).where(eq(worktimeTreatmentOperation.id, operation!.id))).rejects.toThrow();
  });

  it('is rejected or returned only with a comment, which the worker reads; a returned request is sent again', async () => {
    const w = await treatmentWorld();
    await forgottenExit(w, TUESDAY);
    const asked = await askForExit(w, TUESDAY, '19:00');
    await rejects(decideTreatment(w.managerSession.ctx, { requestId: asked.id, outcome: 'reject' }), 'invalid_input', 'comment_required');
    const returned = await decideTreatment(w.managerSession.ctx, { requestId: asked.id, outcome: 'return', comment: 'Confira o horário real.' });
    expect(returned).toMatchObject({ state: 'draft', decisionComment: 'Confira o horário real.' });

    const again = await requestTreatment(w.reportSession.ctx, {
      relationshipId: w.report.relationshipId, day: day(TUESDAY), operations: [includeExit(TUESDAY, '17:05')], justifications: [], requestId: asked.id,
    }, { expectedVersion: returned.version });
    expect(again).toMatchObject({ id: asked.id, state: 'requested', decisionComment: null, operations: [{ kind: 'include' }] });
    const rejected = await expectAuditEvent(w.t, { action: 'worktime.treatment.rejected', subject: { id: asked.id } }, () =>
      decideTreatment(w.managerSession.ctx, { requestId: asked.id, outcome: 'reject', comment: 'Não houve trabalho depois das 17h.' }));
    expect(rejected).toMatchObject({ state: 'rejected', decisionComment: 'Não houve trabalho depois das 17h.' });
    expect((await myTreatments(w.reportSession.ctx, {})).requests[0]).toMatchObject({ state: 'rejected', decisionComment: 'Não houve trabalho depois das 17h.' });
  });

  it('becomes needs_revision when the day changed before the approval, and is then sent again', async () => {
    const w = await treatmentWorld();
    await forgottenExit(w, TUESDAY);
    const asked = await askForExit(w, TUESDAY);
    // The exit arrives from the clock after all.
    await punchAt(w, sp(TUESDAY, '17:03'));
    const decided = await expectAuditEvent(w.t, { action: 'worktime.treatment.needs_revision', subject: { id: asked.id } }, () =>
      decideTreatment(w.managerSession.ctx, { requestId: asked.id, outcome: 'approve' }));
    expect(decided).toMatchObject({ state: 'needs_revision' });
    expect(await kindsOn(w, TUESDAY)).toContain('pending_treatment');

    const withdrawn = await expectAuditEvent(w.t, { action: 'worktime.treatment.withdrawn', subject: { id: asked.id } }, () =>
      withdrawTreatment(w.reportSession.ctx, { requestId: asked.id, reason: 'O relógio registrou.' }, { expectedVersion: decided.version }));
    expect(withdrawn).toMatchObject({ state: 'withdrawn' });
    expect(await kindsOn(w, TUESDAY)).not.toContain('pending_treatment');
  });

  it('supersedes the open request of the same day, and keeps a draft until it is sent', async () => {
    const w = await treatmentWorld();
    await forgottenExit(w, TUESDAY);
    const draft = await requestTreatment(w.reportSession.ctx, {
      relationshipId: w.report.relationshipId, day: day(TUESDAY), operations: [includeExit(TUESDAY)], justifications: [], submit: false,
    });
    expect(draft).toMatchObject({ state: 'draft', approvalCaseId: null });
    expect(await kindsOn(w, TUESDAY)).not.toContain('pending_treatment');
    const first = await askForExit(w, TUESDAY);
    const second = await expectAuditEvent(w.t, { action: 'worktime.treatment.superseded', subject: { id: first.id } }, () => askForExit(w, TUESDAY, '17:10'));
    const mine = await myTreatments(w.reportSession.ctx, {});
    expect(mine.requests.find(item => item.id === draft.id)).toMatchObject({ state: 'superseded' });
    expect(mine.requests.find(item => item.id === first.id)).toMatchObject({ state: 'superseded', supersededBy: second.id });
    expect((await teamTreatmentQueue(w.managerSession.ctx, {})).requests.map(item => item.id)).toEqual([second.id]);
  });

  it('justifies a deviation inside the day: the late entry is no longer a finding once approved', async () => {
    const w = await treatmentWorld();
    await officeDay(w, TUESDAY, '08:40');
    await settle(w);
    expect(await kindsOn(w, TUESDAY)).toContain('late');
    const asked = await requestTreatment(w.reportSession.ctx, {
      relationshipId: w.report.relationshipId,
      day: day(TUESDAY),
      operations: [],
      justifications: [{ deviation: 'late', reasonCode: 'transport_delay', disposition: 'excused_paid' }],
      reason: 'Pane no metrô.',
    });
    await decideTreatment(w.managerSession.ctx, { requestId: asked.id, outcome: 'approve' });
    expect(await kindsOn(w, TUESDAY)).not.toContain('late');
  });

  it('offers the worker what the form needs: the marks around the day, the requests on it and the reasons', async () => {
    const w = await treatmentWorld();
    await forgottenExit(w, TUESDAY);
    const asked = await askForExit(w, TUESDAY);
    const context = await adjustmentContext(w.reportSession.ctx, { day: day(TUESDAY) });
    expect(context).toMatchObject({ relationshipId: w.report.relationshipId, day: TUESDAY, timeZone: 'America/Sao_Paulo' });
    expect(context.marks).toHaveLength(3);
    expect(context.open.map(item => item.id)).toEqual([asked.id]);
    expect(context.reasons.map(item => item.code)).toEqual(expect.arrayContaining(['forgot_to_punch', 'business_travel']));
  });
});

describe('a manager\'s request about a report', () => {
  it('goes to a time specialist, and the worker is told once it applies', async () => {
    const w = await treatmentWorld();
    await forgottenExit(w, TUESDAY);
    const asked = await requestTreatment(w.managerSession.ctx, {
      relationshipId: w.report.relationshipId, day: day(TUESDAY), operations: [includeExit(TUESDAY)], justifications: [], reason: 'Saída confirmada pela portaria.',
    });
    expect(asked).toMatchObject({ state: 'requested', origin: 'manager' });
    // It does not wait on the manager: it is not in their queue, and they cannot decide it.
    expect((await teamTreatmentQueue(w.managerSession.ctx, {})).requests).toEqual([]);
    await rejects(decideTreatment(w.managerSession.ctx, { requestId: asked.id, outcome: 'approve' }), 'no_access');
    const decided = await decideTreatment(w.hrA.ctx, { requestId: asked.id, outcome: 'approve' });
    expect(decided).toMatchObject({ state: 'applied' });
  });

  it('is refused about someone who is not a current report', async () => {
    const w = await treatmentWorld();
    await rejects(requestTreatment(w.reportSession.ctx, {
      relationshipId: w.manager.relationshipId, day: day(TUESDAY), operations: [includeExit(TUESDAY)], justifications: [],
    }), 'no_access');
  });
});

describe('HR\'s treatment', () => {
  it('applies an inclusion at once, with a mandatory reason', async () => {
    const w = await treatmentWorld();
    await forgottenExit(w, TUESDAY);
    const input = { relationshipId: w.report.relationshipId, day: day(TUESDAY), operations: [includeExit(TUESDAY)], justifications: [] };
    await rejects(requestTreatment(w.hrA.ctx, input), 'invalid_input', 'reason_required');
    const applied = await expectAuditEvent(w.t, {
      action: 'worktime.treatment.applied_directly',
      subject: { kind: 'worktime_treatment_request', personId: w.report.personId },
      reason: 'Relógio indisponível.',
    }, () => requestTreatment(w.hrA.ctx, { ...input, reason: 'Relógio indisponível.' }));
    expect(applied).toMatchObject({ state: 'applied', origin: 'hr', approvalCaseId: null });
    expect(await kindsOn(w, TUESDAY)).not.toContain('odd_marks');
  });

  it('sends a disregard of an original punch to a second holder, never to its author', async () => {
    const w = await treatmentWorld();
    // A double tap: two entries a few seconds apart.
    await punchAt(w, sp(TUESDAY, '08:00'), sp(TUESDAY, '08:01'), sp(TUESDAY, '12:00'), sp(TUESDAY, '13:00'), sp(TUESDAY, '17:00'));
    const context = await adjustmentContext(w.reportSession.ctx, { day: day(TUESDAY) });
    const duplicate = context.marks.find(mark => mark.localTime.startsWith('08:01'))!;
    const asked = await requestTreatment(w.hrA.ctx, {
      relationshipId: w.report.relationshipId,
      day: day(TUESDAY),
      operations: [{ kind: 'disregard', targetJournalId: duplicate.journalId, reasonCode: 'duplicate_mark' }],
      justifications: [],
      reason: 'Batida dupla no relógio.',
    });
    expect(asked).toMatchObject({ state: 'requested', origin: 'hr', needsSecondHolder: true });
    await rejects(decideTreatment(w.hrA.ctx, { requestId: asked.id, outcome: 'approve' }), 'no_access');
    const decided = await decideTreatment(w.hrB.ctx, { requestId: asked.id, outcome: 'approve' });
    expect(decided).toMatchObject({ state: 'applied' });
    const view = await viewOf(w, TUESDAY);
    expect(view.marks.map(mark => mark.journalId)).not.toContain(duplicate.journalId);
    expect(view.findings.map(item => item.kind)).not.toContain('odd_marks');
  });

  it('justifies many days and people at once, applied with the note as its reason', async () => {
    const w = await treatmentWorld();
    await officeDay(w, MONDAY, '08:40');
    await officeDay(w, TUESDAY, '08:35');
    await settle(w);
    expect(await kindsOn(w, MONDAY)).toContain('late');
    await rejects(justifyInBulk(w.hrA.ctx, { items: [], reasonCode: 'system_outage', disposition: 'excused_paid', note: 'Quiosque fora do ar' }), 'invalid_input', 'bulk_size');
    const done = await expectAuditEvent(w.t, {
      action: 'worktime.justification.applied_in_bulk',
      subject: { kind: 'worktime_justification', personId: w.report.personId },
      reason: 'Quiosque fora do ar das 8h às 9h.',
    }, () => justifyInBulk(w.hrA.ctx, {
      items: [
        { relationshipId: w.report.relationshipId, day: day(MONDAY), deviation: 'late' },
        { relationshipId: w.report.relationshipId, day: day(TUESDAY), deviation: 'late' },
      ],
      reasonCode: 'system_outage',
      disposition: 'excused_paid',
      note: 'Quiosque fora do ar das 8h às 9h.',
    }));
    expect(done.count).toBe(2);
    expect(await kindsOn(w, MONDAY)).not.toContain('late');
    expect(await kindsOn(w, TUESDAY)).not.toContain('late');
    // Only a time specialist justifies in bulk.
    await rejects(justifyInBulk(w.managerSession.ctx, {
      items: [{ relationshipId: w.report.relationshipId, day: day(MONDAY), deviation: 'late' }], reasonCode: 'system_outage', disposition: 'none', note: 'x',
    }), 'no_permission');
  });
});

describe('Declared Time', () => {
  it('goes to the line manager and, once approved, counts as worked', async () => {
    const w = await treatmentWorld();
    const declared = await expectAuditEvent(w.t, { action: 'worktime.declared_time.requested', subject: { kind: 'worktime_declared_time' } }, () =>
      declareTime(w.reportSession.ctx, {
        relationshipId: w.report.relationshipId, day: day(WEDNESDAY), startsAt: sp(WEDNESDAY, '08:00'), endsAt: sp(WEDNESDAY, '17:00'), timeZone: SAO_PAULO,
        reasonCode: 'business_travel', note: 'Visita a cliente em Campinas.',
      }));
    expect(declared).toMatchObject({ state: 'requested', origin: 'worker' });
    const queue = await teamTreatmentQueue(w.managerSession.ctx, {});
    expect(queue.declared.map(item => item.id)).toEqual([declared.id]);
    const caseOf = (await treatmentRequests(w.hrA.ctx, { state: 'open' })).declared.find(item => item.id === declared.id);
    expect(caseOf).toBeDefined();

    // The Inbox decides the same case.
    const item = (await pendingApprovals(w.managerSession.ctx, {})).find(entry => entry.subject.id === declared.id);
    expect(item).toMatchObject({ requestType: 'worktime.declared_time' });
    await expectAuditEvent(w.t, { action: 'worktime.declared_time.approved', subject: { id: declared.id } }, () =>
      decideCase(w.managerSession.ctx, { caseId: item!.caseId, outcome: 'approved' }));
    const view = await viewOf(w, WEDNESDAY);
    expect(view.findings.map(entry => entry.kind)).not.toContain('no_marks_expected_day');
    expect(view.slices.some(slice => slice.kind === 'declared')).toBe(true);
  });

  it('refuses an interval that ends before it starts or is far from the day', async () => {
    const w = await treatmentWorld();
    const base = { relationshipId: w.report.relationshipId, day: day(WEDNESDAY), timeZone: SAO_PAULO, reasonCode: 'external_work' };
    await rejects(declareTime(w.reportSession.ctx, { ...base, startsAt: sp(WEDNESDAY, '17:00'), endsAt: sp(WEDNESDAY, '08:00') }), 'invalid_input', 'interval_reversed');
    await rejects(declareTime(w.reportSession.ctx, { ...base, startsAt: sp('2026-11-05', '08:00'), endsAt: sp('2026-11-05', '10:00') }), 'invalid_input', 'include_outside_day');
    await rejects(declareTime(w.reportSession.ctx, { ...base, reasonCode: 'no_such_reason', startsAt: sp(WEDNESDAY, '08:00'), endsAt: sp(WEDNESDAY, '10:00') }), 'invalid_input', 'unknown_reason');
  });
});

describe('a Contest', () => {
  it('of HR\'s treatment blocks the day until a holder other than its author answers in writing', async () => {
    const w = await treatmentWorld();
    await forgottenExit(w, TUESDAY);
    const applied = await requestTreatment(w.hrA.ctx, {
      relationshipId: w.report.relationshipId, day: day(TUESDAY), operations: [includeExit(TUESDAY, '17:30')], justifications: [], reason: 'Informado pela chefia.',
    });
    const opened = await expectAuditEvent(w.t, { action: 'worktime.contest.opened', subject: { kind: 'worktime_contest' } }, () =>
      contest(w.reportSession.ctx, { relationshipId: w.report.relationshipId, target: 'treatment', targetId: applied.id, text: 'Saí às 17h, não às 17h30.' }));
    expect(opened).toMatchObject({ state: 'open', target: 'treatment', operationalDay: TUESDAY });
    expect(await kindsOn(w, TUESDAY)).toContain('open_contest');
    // Only the worker contests their own time.
    await rejects(contest(w.managerSession.ctx, { relationshipId: w.report.relationshipId, target: 'day', day: day(TUESDAY), text: 'x' }), 'no_access');

    await rejects(answerContest(w.hrA.ctx, { contestId: opened.id, outcome: 'dismissed', answer: 'Mantido.' }), 'no_access', 'author_cannot_answer');
    await rejects(answerContest(w.reportSession.ctx, { contestId: opened.id, outcome: 'upheld', answer: 'Sim.' }), 'no_permission');
    const answered = await expectAuditEvent(w.t, { action: 'worktime.contest.answered', subject: { id: opened.id } }, () =>
      answerContest(w.hrB.ctx, { contestId: opened.id, outcome: 'partly_upheld', answer: 'Conferido com a portaria: 17h10.' }, { expectedVersion: opened.version }));
    expect(answered).toMatchObject({ state: 'partly_upheld', answer: 'Conferido com a portaria: 17h10.' });
    expect(await kindsOn(w, TUESDAY)).not.toContain('open_contest');
    expect((await myTreatments(w.reportSession.ctx, {})).contests[0]).toMatchObject({ state: 'partly_upheld', answer: 'Conferido com a portaria: 17h10.' });
  });

  it('of a day is the worker\'s, and a treatment not yet applied cannot be contested', async () => {
    const w = await treatmentWorld();
    await forgottenExit(w, TUESDAY);
    const asked = await askForExit(w, TUESDAY);
    await rejects(contest(w.reportSession.ctx, { relationshipId: w.report.relationshipId, target: 'treatment', targetId: asked.id, text: 'x' }), 'domain_rule_violated', 'only_applied_contested');
    const opened = await contest(w.reportSession.ctx, { relationshipId: w.report.relationshipId, target: 'day', day: day(MONDAY), text: 'Trabalhei neste dia.' });
    expect(opened).toMatchObject({ target: 'day', operationalDay: MONDAY, state: 'open' });
  });
});

describe('the Watched Streams', () => {
  const sheets = definePeriodOwner({ owner: 'treatment-test', reopenPermission: 'huvela.treatment_test.reopen' });

  it('report every applied treatment and Declared Time inside a closed period as a Period Impact', async () => {
    const w = await treatmentWorld();
    const subjectId = w.report.relationshipId;
    await sheets.lock(w.t.ctx, {
      kind: 'time_sheet', from: day('2026-11-01'), to: day('2026-11-15'), artifact: { kind: 'treatment_test_sheet', id: deterministicId('treatment-test', 'sheet') }, uses: [],
      watches: [{ stream: 'worktime.treatment', subjectId }, { stream: 'worktime.declared_time', subjectId }],
    });
    await forgottenExit(w, TUESDAY);
    await requestTreatment(w.hrA.ctx, { relationshipId: subjectId, day: day(TUESDAY), operations: [includeExit(TUESDAY)], justifications: [], reason: 'Informado.' });
    await justifyInBulk(w.hrA.ctx, { items: [{ relationshipId: subjectId, day: day(MONDAY), deviation: 'late' }], reasonCode: 'system_outage', disposition: 'none', note: 'Queda do sistema.' });
    await declareTime(w.hrA.ctx, {
      relationshipId: subjectId, day: day(WEDNESDAY), startsAt: sp(WEDNESDAY, '08:00'), endsAt: sp(WEDNESDAY, '12:00'), timeZone: SAO_PAULO, reasonCode: 'training', note: 'Treinamento externo.',
    });
    const impacts = await sheets.impacts(w.t.ctx, {});
    expect(impacts.map(item => [item.stream, item.touched.from]).sort()).toEqual([
      ['worktime.declared_time', WEDNESDAY],
      ['worktime.treatment', MONDAY],
      ['worktime.treatment', TUESDAY],
    ]);
  });
});

describe('typed errors', () => {
  it('names the rule and the field of a request that cannot be made', async () => {
    const w = await treatmentWorld();
    await forgottenExit(w, TUESDAY);
    const base = { relationshipId: w.report.relationshipId, day: day(TUESDAY), justifications: [] };
    await rejects(requestTreatment(w.reportSession.ctx, { ...base, operations: [] }), 'invalid_input', 'empty_request');
    await rejects(requestTreatment(w.reportSession.ctx, { ...base, operations: [includeExit('2026-11-05')] }), 'invalid_input', 'include_outside_day');
    await rejects(requestTreatment(w.reportSession.ctx, { ...base, operations: [{ ...includeExit(TUESDAY), reasonCode: 'no_such_reason' }] }), 'invalid_input', 'unknown_reason');
    await rejects(requestTreatment(w.reportSession.ctx, { ...base, day: day('2023-06-01'), operations: [includeExit('2023-06-01')] }), 'invalid_input', 'day_outside_relationship');
    const [other] = await testLegalEntities(w.t, 1);
    const stranger = w.t.people.addRelationship({ name: 'Ana Ribeiro', legalEntityId: other!, start: day('2024-01-02') });
    await rejects(requestTreatment(w.reportSession.ctx, { ...base, relationshipId: stranger.relationshipId, operations: [includeExit(TUESDAY)] }), 'no_access');
    await rejects(withdrawTreatment(w.reportSession.ctx, { requestId: deterministicId('treatment-test', 'none') }), 'not_found', 'request_not_found');
  });

  it('refuses a withdrawal by someone else and a stale version', async () => {
    const w = await treatmentWorld();
    await forgottenExit(w, TUESDAY);
    const asked = await askForExit(w, TUESDAY);
    await rejects(withdrawTreatment(w.managerSession.ctx, { requestId: asked.id }), 'no_access', 'not_your_request');
    await rejects(withdrawTreatment(w.reportSession.ctx, { requestId: asked.id }, { expectedVersion: asked.version + 5 }), 'version_conflict');
    const rows = await w.t.db.select().from(worktimeTreatmentOperation).where(and(eq(worktimeTreatmentOperation.requestId, asked.id)));
    expect(rows).toHaveLength(1);
  });
});
