/**
 * The routes of the `timeclock` area and their access cases as data: the Host denies, another
 * Organization is not served, a Grant over another Legal Entity does not reach a mark, a self-only
 * record is its subject's and no Grant's, and Capture Evidence is read only with a reason, logged.
 */
import { describe, expect, it } from 'vitest';
import { builtinRecorderFor } from '../../../server/areas/timeclock/recorders/recorders';
import { appendRecord } from '../../../server/areas/timeclock/journal/append';
import { timeclockCaptureEvidence } from '../../../server/areas/timeclock/capture/schema';
import { defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../server/kernel/time';
import punchPoliciesGet from '../../../server/api/huvela/ui/timeclock/punch-policies.get';
import punchPoliciesPut from '../../../server/api/huvela/ui/timeclock/punch-policies.put';
import recorderClose from '../../../server/api/huvela/ui/timeclock/recorders/[recorderId]/close.post';
import recorderJournal from '../../../server/api/huvela/ui/timeclock/recorders/[recorderId]/journal.get';
import recorderRawMarks from '../../../server/api/huvela/ui/timeclock/recorders/[recorderId]/raw-marks.get';
import recorderVerify from '../../../server/api/huvela/ui/timeclock/recorders/[recorderId]/verify.get';
import recorderPut from '../../../server/api/huvela/ui/timeclock/recorders/[recorderId].put';
import recordersGet from '../../../server/api/huvela/ui/timeclock/recorders.get';
import recordersPost from '../../../server/api/huvela/ui/timeclock/recorders.post';
import evidenceGet from '../../../server/api/huvela/ui/timeclock/evidence/[journalId].get';
import myEvidenceGet from '../../../server/api/huvela/ui/timeclock/me/evidence/[journalId].get';
import myPunchesPost from '../../../server/api/huvela/ui/timeclock/me/punches.post';
import myReceiptGet from '../../../server/api/huvela/ui/timeclock/me/receipts/[journalId].get';
import myReceiptsGet from '../../../server/api/huvela/ui/timeclock/me/receipts.get';
import myTimeGet from '../../../server/api/huvela/ui/timeclock/me/time.get';
import { type TestContext, describeAccessCases, recordTestAuditEvent, testLegalEntities } from '../../support';
import { brazilianEntity, hire, linkSession } from './world';
import { testEstablishment } from '../people/placement';

const NOW = Instant.parse('2026-11-14T12:00:00.000Z');

/** A mark of a given Person in a built-in Recorder of a Legal Entity, written as the area would, and optionally its evidence. */
const arrangeMark = defineCommand('test.timeclockArrangeMark', async (ctx, input: { personId: Id; relationshipId: Id; legalEntityId: Id; evidence: boolean }) => {
  const recorder = await builtinRecorderFor(ctx, { legalEntityId: input.legalEntityId, establishmentId: null, on: LocalDate.parse('2026-11-14') });
  const row = await appendRecord(ctx, {
    recorderId: recorder.id,
    kind: 'punch',
    recordedAt: NOW,
    payload: {
      punchedAt: NOW,
      timeZone: TimeZone.parse('Europe/Lisbon'),
      offsetSeconds: 0,
      localDate: LocalDate.parse('2026-11-14'),
      localTime: LocalTime.parse('12:00:00'),
      collector: 'web',
      transport: 'direct',
      online: true,
      identification: 'session',
      personId: input.personId,
      relationshipId: input.relationshipId,
      legalEntityId: input.legalEntityId,
      annotations: [],
    },
  });
  if (input.evidence) {
    await ctx.tx.insert(timeclockCaptureEvidence).values({
      organizationId: ctx.organization.id,
      journalId: row.id,
      personId: input.personId,
      relationshipId: input.relationshipId,
      legalEntityId: input.legalEntityId,
      latitude: '38.7223',
      longitude: '-9.1393',
      accuracyMeters: 12,
      salt: 'aa',
      commitment: 'bb',
      disposeOn: LocalDate.parse('2027-11-14'),
    });
  }
  await recordTestAuditEvent(ctx);
  return { recorderId: recorder.id, journalId: row.id };
});

const subjectMark = (t: TestContext, subject: { personId: Id; relationshipId: Id; legalEntityId: Id }, evidence = false) => arrangeMark(t.ctx, { ...subject, evidence });

/** A Recorder with one mark of the matrix's subject. */
const recorderRequest = async (t: TestContext, subject: { personId: Id; relationshipId: Id; legalEntityId: Id }, query: Record<string, string> = {}) => {
  const { recorderId } = await subjectMark(t, subject);
  return { request: { params: { recorderId }, query }, markers: [subject.relationshipId] };
};

/** A Recorder with a mark of a Person of the first Legal Entity of the Organization. */
async function someRecorder(t: TestContext) {
  const [entity] = await testLegalEntities(t, 1);
  const person = t.people.addRelationship({ name: 'Rota Ponto', legalEntityId: entity!, start: LocalDate.parse('2024-01-02') });
  const { recorderId } = await subjectMark(t, { personId: person.personId, relationshipId: person.relationshipId, legalEntityId: entity! });
  return { entity: entity!, recorderId, person };
}

describe('routes: the punch', () => {
  describeAccessCases({
    name: 'POST /api/huvela/ui/timeclock/me/punches',
    route: myPunchesPost,
    arrange: async (t) => {
      const hired = await hire(t, { legalEntityId: await brazilianEntity(t) });
      await linkSession(t, hired.personId);
      return { method: 'POST', headers: { 'idempotency-key': 'route-punch-0001' }, body: { collector: 'web', idempotencyKey: 'route-punch-0001' } };
    },
    anotherOrganization: (response) => {
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.body).toMatchObject({ code: 'domain_rule_violated' });
    },
  });

  it('answers 201 with the receipt, and the same receipt for a retry', async () => {
    const t = await (await import('./world')).administrator();
    const hired = await hire(t, { legalEntityId: await brazilianEntity(t) });
    await linkSession(t, hired.personId);
    const request = { method: 'POST' as const, headers: { 'idempotency-key': 'route-punch-0002' }, body: { collector: 'mobile', idempotencyKey: 'route-punch-0002', declaredDirection: 'in' } };
    const first = await t.request<{ receipt: { journalId: string; declaredDirection: string }; replayed: boolean }>(myPunchesPost, request);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ replayed: false, receipt: { declaredDirection: 'in' } });
    const again = await t.request<{ receipt: { journalId: string }; replayed: boolean }>(myPunchesPost, request);
    expect(again.body.receipt.journalId).toBe(first.body.receipt.journalId);
    const invalid = await t.request(myPunchesPost, { method: 'POST', body: { collector: 'kiosk', idempotencyKey: 'route-punch-0003' } });
    expect(invalid).toMatchObject({ status: 400, body: { code: 'invalid_input' } });
  });
});

describe('routes: the worker\'s own reads', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/me/time',
    route: myTimeGet,
    arrange: async (t) => {
      await linkSession(t, (await hire(t, { legalEntityId: await brazilianEntity(t) })).personId);
      return {};
    },
    anotherOrganization: (response) => {
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ linked: false, relationships: [], recent: [] });
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/me/receipts',
    route: myReceiptsGet,
    arrange: async (t) => {
      await linkSession(t, (await hire(t, { legalEntityId: await brazilianEntity(t) })).personId);
      return {};
    },
    anotherOrganization: (response) => {
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ items: [], nextBefore: null });
    },
    selfOnly: {
      capability: 'huvela.self.use',
      expect: 'absent',
      arrange: async (t, subject) => {
        const { journalId } = await subjectMark(t, subject);
        return { request: {}, markers: [journalId] };
      },
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/me/receipts/[journalId]',
    route: myReceiptGet,
    arrange: async (t) => {
      const { person, recorderId } = await someRecorder(t);
      void recorderId;
      const { journalId } = await subjectMark(t, { personId: person.personId, relationshipId: person.relationshipId, legalEntityId: person.legalEntityId });
      return { params: { journalId } };
    },
    selfOnly: {
      capability: 'huvela.self.use',
      arrange: async (t, subject) => {
        const { journalId } = await subjectMark(t, subject);
        return { request: { params: { journalId } }, markers: [journalId] };
      },
    },
  });
});

describe('routes: Capture Evidence', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/me/evidence/[journalId]',
    route: myEvidenceGet,
    arrange: async (t) => {
      const { person } = await someRecorder(t);
      const { journalId } = await subjectMark(t, { personId: person.personId, relationshipId: person.relationshipId, legalEntityId: person.legalEntityId }, true);
      return { params: { journalId } };
    },
    selfOnly: {
      capability: 'huvela.self.use',
      arrange: async (t, subject) => {
        const { journalId } = await subjectMark(t, subject, true);
        return { request: { params: { journalId } }, markers: ['38.7223'] };
      },
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/evidence/[journalId]',
    route: evidenceGet,
    arrange: async (t) => {
      const { person } = await someRecorder(t);
      const { journalId } = await subjectMark(t, { personId: person.personId, relationshipId: person.relationshipId, legalEntityId: person.legalEntityId }, true);
      return { params: { journalId }, query: { reason: 'Contestação aberta' } };
    },
    population: {
      capability: 'huvela.protected.read',
      arrange: async (t, subject) => {
        const { journalId } = await subjectMark(t, subject, true);
        return { request: { params: { journalId }, query: { reason: 'Contestação aberta' } }, markers: ['38.7223'] };
      },
    },
    requiresReason: {
      capability: 'huvela.protected.read',
      arrange: async (t, subject) => {
        const { journalId } = await subjectMark(t, subject, true);
        return { request: { params: { journalId } }, markers: ['38.7223'] };
      },
      withReason: (request, reason) => ({ ...request, query: { ...request.query, reason } }),
    },
  });
});

describe('routes: Recorders and their journals', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/recorders',
    route: recordersGet,
    arrange: async (t) => {
      await someRecorder(t);
      return {};
    },
    anotherOrganization: (response) => {
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ items: [] });
    },
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/timeclock/recorders',
    route: recordersPost,
    arrange: async (t) => {
      const legalEntityId = await brazilianEntity(t);
      return { method: 'POST', body: { legalEntityId, kind: 'external_device', name: 'Relógio', classification: 'rep_c' } };
    },
  });

  describeAccessCases({
    name: 'PUT /api/huvela/ui/timeclock/recorders/[recorderId]',
    route: recorderPut,
    arrange: async (t) => {
      const { recorderId } = await someRecorder(t);
      return { method: 'PUT', params: { recorderId }, body: { name: 'Portaria' } };
    },
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/timeclock/recorders/[recorderId]/close',
    route: recorderClose,
    arrange: async (t) => {
      const { recorderId } = await someRecorder(t);
      return { method: 'POST', params: { recorderId }, body: { reason: 'Troca' } };
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/recorders/[recorderId]/verify',
    route: recorderVerify,
    arrange: async (t) => {
      const { recorderId } = await someRecorder(t);
      return { params: { recorderId } };
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/recorders/[recorderId]/journal',
    route: recorderJournal,
    arrange: async (t) => {
      const { recorderId } = await someRecorder(t);
      return { params: { recorderId } };
    },
    population: {
      capability: 'huvela.timeclock.manage',
      expect: 'absent',
      arrange: (t, subject) => recorderRequest(t, subject),
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/recorders/[recorderId]/raw-marks',
    route: recorderRawMarks,
    arrange: async (t) => {
      const { recorderId } = await someRecorder(t);
      return { params: { recorderId }, query: { from: '2026-11-01', to: '2026-11-30' } };
    },
    population: {
      capability: 'huvela.timeclock.manage',
      expect: 'absent',
      arrange: (t, subject) => recorderRequest(t, subject, { from: '2026-11-01', to: '2026-11-30' }),
    },
  });
});

describe('routes: Punch Policies', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/timeclock/punch-policies',
    route: punchPoliciesGet,
    arrange: async () => ({}),
    anotherOrganization: (response) => {
      expect(response.body).toEqual({ items: [] });
    },
  });

  describeAccessCases({
    name: 'PUT /api/huvela/ui/timeclock/punch-policies',
    route: punchPoliciesPut,
    arrange: async (t) => {
      const establishmentId = await testEstablishment(t, await brazilianEntity(t));
      return { method: 'PUT', body: { establishmentId, methods: ['web', 'mobile'], location: 'off', photo: 'off' } };
    },
  });
});
