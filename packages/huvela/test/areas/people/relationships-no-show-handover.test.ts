/**
 * Two behaviours of the `people` area's relationships, through the area's entry point:
 *
 * - The no-show: a confirmed relationship whose start has passed is cancelled within the pack's
 *   window (the Brazil pack's, read from the pack) when nobody objects through the objections
 *   port, refused outside it, under a pack without a window, or when a source objects; the
 *   Employment tab reads the window's last day.
 * - The hand-over to `journeys`: without a registration both pages behave as before; with a fake
 *   `journeys` registered, `handOverHiring` (the new-person page) and `handOverTermination` (the
 *   termination step) call it inside their own checks, record their audit events and refuse a
 *   destination outside `/huvela/`.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addIdentifier, cancelRelationship, chainOf, confirmRelationship, createPerson, draftRelationship, employmentOf, handOverHiring, handOverTermination, handoverOptions,
  peoplePortAdapter, status,
} from '../../../server/areas/people';
import {
  type HandoverOpened, type JourneyHandover, type NoShowSubject, type OffboardingHandoverInput, journeyHandover, registerCancellationObjection, registerJourneyHandover,
} from '../../../server/areas/people/ports';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { peopleMovement } from '../../../server/areas/people/relationships/core/schema';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { type Id, newId } from '../../../server/kernel/ids';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import handoverRoute from '../../../server/api/huvela/ui/people/handover.get';
import offboardingRoute from '../../../server/api/huvela/ui/people/relationships/[relationshipId]/offboarding.post';
import { type TestContext, createTestContext, expectAuditEvent, grantFor, testLegalEntities } from '../../support';
import { placementFacts } from './placement';

const day = (text: string) => LocalDate.parse(text);
const HR = ['huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage', 'huvela.movements.request'];
let names = 0;

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
registerDefaults('people', peopleDefaults);

afterEach(() => {
  vi.restoreAllMocks();
});

async function hr(): Promise<TestContext> {
  const t = await createTestContext({ permissions: 'all' });
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  return t;
}

async function brazilianEntity(t: TestContext): Promise<Id> {
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot('no-show-test:company'), 1),
    legalName: 'Empresa Teste Ausência Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  return entity.id;
}

/** A confirmed employee starting on `start` (a Brazilian one gets a CPF first). */
async function hire(t: TestContext, legalEntityId: Id, start: string, brazilian = false): Promise<{ id: Id; personId: Id; version: number }> {
  names += 1;
  const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: `Caio Moreira ${names}`, givenNames: 'Caio', familyNames: `Moreira ${names}`, birthDate: day('1991-08-20') } })).id;
  if (brazilian) await addIdentifier(t.ctx, { personId, scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf(`no-show-test:${names}`) });
  const drafted = await draftRelationship(t.ctx, { personId, legalEntityId, kind: 'employee', start: day(start), contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, legalEntityId) });
  const confirmed = await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, version: confirmed.relationship.version };
}

describe('cancelling a no-show', () => {
  it('cancels a started relationship within the pack\'s window when nobody objects, and the Employment tab shows the window', async () => {
    const t = await hr();
    const entity = await brazilianEntity(t);
    // TEST_NOW is 2026-11-14; the br window is read from the pack, so the start is placed inside it.
    const hired = await hire(t, entity, '2026-11-10', true);
    const tab = await employmentOf(t.ctx, { personId: hired.personId });
    const until = tab.relationships[0]!.employment!.noShowUntil;
    expect(until).not.toBeNull();
    expect(LocalDate.compare(until!, day('2026-11-14'))).toBeGreaterThanOrEqual(0);

    const seen: NoShowSubject[] = [];
    const unregister = registerCancellationObjection({ id: 'test.listens', async objections(_ctx, subject) {
      seen.push(subject);
      return [];
    } });
    try {
      const cancelled = await expectAuditEvent(t, { action: 'people.relationship.cancelled', reason: 'Não compareceu no primeiro dia', subject: { kind: 'employment_relationship', id: hired.id } },
        () => cancelRelationship(t.ctx, { relationshipId: hired.id, reason: 'Não compareceu no primeiro dia' }, { expectedVersion: hired.version }));
      expect(cancelled).toMatchObject({ recordState: 'cancelled' });
      expect(seen).toEqual([expect.objectContaining({ relationshipId: hired.id, start: '2026-11-10', today: '2026-11-14', kind: 'employee' })]);
      expect((await status(t.ctx, { relationshipId: hired.id, date: day('2026-11-12') })).state).toBe('cancelled');
      const [movement] = await t.db.select().from(peopleMovement).where(eq(peopleMovement.relationshipId, hired.id));
      expect(movement!.state).toBe('cancelled');
    }
    finally {
      unregister();
    }
  });

  it('is refused when an area objects, outside the window, and under a pack without a window', async () => {
    const t = await hr();
    const entity = await brazilianEntity(t);
    const hired = await hire(t, entity, '2026-11-12', true);
    const unregister = registerCancellationObjection({ id: 'test.timeclock', async objections() {
      return [{ source: 'test.timeclock', labelKey: 'test.marks_recorded' }];
    } });
    try {
      await expect(cancelRelationship(t.ctx, { relationshipId: hired.id, reason: 'Não compareceu' }, { expectedVersion: hired.version }))
        .rejects.toMatchObject({ code: 'domain_rule_violated', params: { count: 1 }, details: { rule: 'cancellation_objected', objections: [{ source: 'test.timeclock', labelKey: 'test.marks_recorded' }] } });
    }
    finally {
      unregister();
    }

    const long = await hire(t, entity, '2026-09-01', true);
    await expect(cancelRelationship(t.ctx, { relationshipId: long.id, reason: 'Não compareceu' }, { expectedVersion: long.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'no_show_window_passed' }, params: { start: '2026-09-01' } });
    expect((await employmentOf(t.ctx, { personId: long.personId })).relationships[0]!.employment!.noShowUntil).toBeNull();

    const [generic] = await testLegalEntities(t, 1);
    const elsewhere = await hire(t, generic!, '2026-11-13');
    await expect(cancelRelationship(t.ctx, { relationshipId: elsewhere.id, reason: 'No-show' }, { expectedVersion: elsewhere.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'already_started' } });
  });
});

type HandoverParts = Partial<Pick<JourneyHandover, 'openHiring' | 'openOffboarding'>>;

/**
 * Swaps the parts of the hand-over for fakes and returns what puts them back: `journeys` registers
 * its own at boot, and one hand-over is registered at a time, so a test replaces its parts (or
 * registers one when none is).
 */
function fakeHandover(parts: HandoverParts): () => void {
  const registered = journeyHandover() as { openHiring?: JourneyHandover['openHiring']; openOffboarding?: JourneyHandover['openOffboarding'] } | null;
  if (!registered) return registerJourneyHandover({ id: 'test.journeys', ...parts });
  const before: HandoverParts = { openHiring: registered.openHiring, openOffboarding: registered.openOffboarding };
  Object.assign(registered, { openHiring: parts.openHiring, openOffboarding: parts.openOffboarding });
  return () => {
    Object.assign(registered, before);
  };
}

describe('the hand-over to journeys', () => {
  it('is absent while journeys registers no part: both pages keep their own flow', async () => {
    const t = await hr();
    const restore = fakeHandover({});
    try {
      expect(await handoverOptions(t.ctx, {})).toEqual({ hiring: false, offboarding: false });
      expect(await t.request(handoverRoute, { method: 'GET' })).toMatchObject({ status: 200, body: { hiring: false, offboarding: false } });
      const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: 'Lia Fontes', givenNames: 'Lia', familyNames: 'Fontes', birthDate: day('1999-01-04') } })).id;
      await expect(handOverHiring(t.ctx, { personId })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'handover_unavailable' } });
    }
    finally {
      restore();
    }
  });

  it('opens a Hiring Case from the new-person page and an Offboarding Case from the termination step', async () => {
    const t = await hr();
    const [entity] = await testLegalEntities(t, 1);
    const hirings: Id[] = [];
    const endings: OffboardingHandoverInput[] = [];
    const unregister = fakeHandover({
      async openHiring(_ctx, input): Promise<HandoverOpened> {
        hirings.push(input.personId);
        return { caseId: newId(), to: `/huvela/journeys/hiring/${input.personId}` };
      },
      async openOffboarding(_ctx, input): Promise<HandoverOpened> {
        endings.push(input);
        return { caseId: newId(), to: `/huvela/journeys/offboarding/${input.relationshipId}` };
      },
    });
    try {
      expect(await handoverOptions(t.ctx, {})).toEqual({ hiring: true, offboarding: true });
      expect(() => registerJourneyHandover({ id: 'test.other' })).toThrow(/already registered/);

      const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: 'Lia Fontes', givenNames: 'Lia', familyNames: 'Fontes', birthDate: day('1999-01-04') } })).id;
      const hiring = await expectAuditEvent(t, { action: 'people.person.hiring_handed_over', subject: { kind: 'person', id: personId } },
        () => handOverHiring(t.ctx, { personId }));
      expect(hiring).toMatchObject({ caseId: expect.any(String), to: `/huvela/journeys/hiring/${personId}` });
      expect(hirings).toEqual([personId]);

      const hired = await hire(t, entity!, '2024-03-04');
      const version = (await chainOf(t.ctx, { personId: hired.personId })).chapters[0]!.version;
      await expect(handOverTermination(t.ctx, { relationshipId: hired.id, lastDay: day('2024-01-01'), reasonCode: 'resignation' }, { expectedVersion: version }))
        .rejects.toMatchObject({ details: { rule: 'last_day_before_start' } });
      await expect(handOverTermination(t.ctx, { relationshipId: hired.id, lastDay: day('2026-11-30'), reasonCode: 'invented' }, { expectedVersion: version }))
        .rejects.toMatchObject({ details: { rule: 'unknown_reason' } });
      await expect(handOverTermination(t.ctx, { relationshipId: hired.id, lastDay: day('2026-11-30'), reasonCode: 'resignation' }, { expectedVersion: version + 1 }))
        .rejects.toMatchObject({ code: 'version_conflict' });
      const offboarding = await expectAuditEvent(t, { action: 'people.relationship.offboarding_handed_over', subject: { kind: 'employment_relationship', id: hired.id } },
        () => handOverTermination(t.ctx, { relationshipId: hired.id, lastDay: day('2026-11-30'), reasonCode: 'resignation' }, { expectedVersion: version }));
      expect(offboarding.to).toBe(`/huvela/journeys/offboarding/${hired.id}`);
      expect(endings).toEqual([{ relationshipId: hired.id, personId: hired.personId, legalEntityId: entity, lastDay: '2026-11-30', reasonCode: 'resignation' }]);
      // No termination Movement was drafted: the Offboarding Case submits it once decided.
      const movements = await t.db.select().from(peopleMovement).where(and(eq(peopleMovement.relationshipId, hired.id), eq(peopleMovement.type, 'termination')));
      expect(movements).toEqual([]);

      const routed = await t.request(offboardingRoute, {
        method: 'POST',
        params: { relationshipId: hired.id },
        body: { lastDay: '2026-12-15', reasonCode: 'resignation' },
        headers: { 'if-match': `"${version}"` },
      });
      expect(routed).toMatchObject({ status: 201, body: { to: `/huvela/journeys/offboarding/${hired.id}` } });
    }
    finally {
      unregister();
    }
  });

  it('refuses a destination outside /huvela/', async () => {
    const t = await hr();
    const unregister = fakeHandover({
      async openHiring(): Promise<HandoverOpened> {
        return { caseId: newId(), to: 'https://example.test/phish' };
      },
    });
    try {
      expect(await handoverOptions(t.ctx, {})).toEqual({ hiring: true, offboarding: false });
      const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: 'Lia Fontes', givenNames: 'Lia', familyNames: 'Fontes', birthDate: day('1999-01-04') } })).id;
      await expect(handOverHiring(t.ctx, { personId })).rejects.toThrow(/under \/huvela\//);
    }
    finally {
      unregister();
    }
  });
});
