import { describe, expect, it } from 'vitest';
import { resolve } from '../../../server/areas/journeys';
import { hiringPort, journeyBlocksPort, offboardingPort, type OffboardingPlanQuestion } from '../../../server/areas/journeys/ports';
import { capability, portFor } from '../../../server/kernel/country';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { createTestContext, grantFor, testLegalEntities } from '../../support';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';

const day = LocalDate.parse;
const givenOn = day('2026-06-15');
const planInput: OffboardingPlanQuestion = {
  modality: 'dismissal', notifyingParty: 'employer', regime: 'in_lieu', givenOn, start: day('2023-01-10'), requestedLastDay: null, noticeDays: null,
};

describe('the Journeys country ports at boot', () => {
  it('resolves the Brazilian hiring and ending blocks and leaves the generic block empty', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await grantFor(t, t, { capabilities: ['huvela.journeys.configure', 'huvela.journeys.manage', 'huvela.journeys.view'] });
    const br = await createLegalEntity(t.ctx, {
      country: 'BR', taxId: cnpjOf(fictionalCnpjRoot('journeys-pack-test'), 1), legalName: 'Empresa Teste Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
    });
    const [generic] = await testLegalEntities(t, 1);
    const brazilian = t.people.addRelationship({ name: 'Lia Leme', legalEntityId: br.id, start: givenOn });
    const portuguese = t.people.addRelationship({ name: 'Rui Neto', legalEntityId: generic!, start: givenOn });
    const hiring = await resolve(t.ctx, { kind: 'hiring', relationshipId: brazilian.relationshipId, date: givenOn });
    expect(hiring.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'pack_primary_identifier', origin: 'pack', waiver: 'never' }),
      expect.objectContaining({
        key: 'pack_admission_filing', origin: 'pack', waiver: 'held_outside',
        completion: { kind: 'action', action: 'payroll.admission_filing', params: {} },
        due: { kind: 'reference', reference: 'start_date', offset: 1, unit: 'calendar', direction: 'before' },
      }),
    ]));
    const ending = await resolve(t.ctx, {
      kind: 'offboarding', relationshipId: brazilian.relationshipId, date: givenOn,
      referenceDates: { last_day_worked: givenOn, termination_date: givenOn, communicated_at: givenOn },
    });
    expect(ending.items).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'pack_termination_settlement', origin: 'pack' })]));
    expect(ending.items).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'pack_vacation_settlement', completion: { kind: 'action', action: 'time-off.settlement', params: {} } })]));
    const other = await resolve(t.ctx, { kind: 'hiring', relationshipId: portuguese.relationshipId, date: givenOn });
    expect(other.items.filter(item => item.origin === 'pack')).toEqual([]);
    expect(capability({ country: 'PT' }, journeyBlocksPort, givenOn).level).toBe('supported');
    expect(capability({ country: 'PT' }, offboardingPort, givenOn).level).toBe('unsupported');
  });

  // Lei 12.506/2011. To be validated: the table does not settle worked days above 30, nor waiver.
  it.each([
    ['2025-06-16', 0, '2026-07-15'],
    ['2025-06-15', 3, '2026-07-18'],
    ['2023-01-10', 9, '2026-07-24'],
    ['2000-02-29', 60, '2026-09-13'],
  ])('uses full years of service and caps employer notice (start %s)', (start, proportionalDays, projectedEnd) => {
    const pack = portFor({ country: 'BR' }, offboardingPort, givenOn);
    expect(pack.plan({ ...planInput, start: day(start) })).toMatchObject({
      notice: { baseDays: 30, proportionalDays, source: 'law' }, lastDayWorked: givenOn, terminationDate: givenOn, projectedEnd,
    });
  });

  // CLT arts. 477, 481, 482, 484-A and 487; Lei 6.858/1980 for death. To be validated:
  // final deadline anchors, reciprocal early-term clauses and projection under art. 484-A.
  it.each([
    ['dismissal', 'worked', null, '2026-07-24', null],
    ['resignation', 'worked', null, '2026-07-15', null],
    ['dismissal_for_cause', 'none', null, '2026-06-15', null],
    ['mutual_agreement', 'in_lieu', null, '2026-06-15', '2026-07-24'],
    ['end_of_term', 'none', '2026-06-30', '2026-06-30', null],
    ['early_term_break', 'none', '2026-06-20', '2026-06-20', null],
    ['death', 'none', '2026-06-12', '2026-06-12', null],
    ['engagement_end', 'none', '2026-06-20', '2026-06-20', null],
  ] as const)('keeps worked, termination and projection dates distinct for %s', (modality, regime, requested, end, projectedEnd) => {
    const pack = portFor({ country: 'BR' }, offboardingPort, givenOn);
    const plan = pack.plan({ ...planInput, modality, regime, notifyingParty: modality === 'resignation' ? 'worker' : 'employer', requestedLastDay: requested ? day(requested) : null });
    expect(plan).toMatchObject({ lastDayWorked: end, terminationDate: end, projectedEnd });
    if (modality === 'engagement_end') expect(plan.deadlines).toEqual([]);
    if (modality === 'mutual_agreement') expect(plan.requiredAcceptances).toEqual(['mutual_agreement_instrument']);
  });

  // ADCT art. 10 II (five months after birth; committee candidacy to one year after term),
  // Lei 8.213/1991 art. 118 (12 months from cessation), CLT arts. 510-D, 543 and 500.
  // The sources own those windows; severity and assisted evidence still need validation.
  it('classifies protected findings without treating missing evidence as clear', () => {
    const pack = portFor({ country: 'BR' }, offboardingPort, givenOn);
    const window = { from: givenOn, until: day('2026-07-24') };
    const findings = ['pregnancy', 'committee', 'union_office', 'employee_representation', 'work_accident'].map(code => ({ source: 'test', code, outcome: 'warn' as const }));
    const unknown = { source: 'test', code: 'pregnancy', outcome: 'unknown' } as const;
    expect(pack.assess([...findings, unknown], 'dismissal', window).map(item => item.outcome)).toEqual(['block', 'block', 'block', 'block', 'review', 'unknown']);
    expect(pack.assess(findings.slice(0, 1), 'resignation', window)).toContainEqual({ source: 'journeys.statutory_review', code: 'assisted_resignation', outcome: 'review' });
    expect(pack.assess([
      { source: 'test', code: 'pregnancy', outcome: 'warn', from: day('2026-07-24') },
      { source: 'test', code: 'committee', outcome: 'warn', until: day('2026-06-14') },
    ], 'dismissal', window).map(item => item.outcome)).toEqual(['block', 'clear']);
  });

  it('selects the Brazilian telework and apprentice instruments without adding them to the generic kit', () => {
    const question = { kind: 'employee', facts: { arrangement: 'remote', workerCategory: '103' } } as const;
    expect(portFor({ country: 'BR' }, hiringPort, givenOn).kitFor(question)).toMatchObject([
      { key: 'journeys.employment_contract', externalSigners: ['training_entity'] }, { key: 'journeys.telework_term' },
    ]);
    expect(portFor({ country: 'PT' }, hiringPort, givenOn).kitFor(question)).toEqual([]);
  });
});
