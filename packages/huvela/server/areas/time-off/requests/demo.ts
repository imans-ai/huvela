/**
 * Operation group `requests`'s part of the `time-off` area's demo: requests in every state of the
 * group, in Sales, Marketing and Finance (a draft, two pending, one returned, one approved and
 * upcoming, one rejected with a reason, one withdrawn, one cancelled after approval), one pending
 * request of the employee persona waiting for the manager persona, and one pending request in
 * Lisbon on the company policy.
 *
 * The Brazilian requests use an Organization type the demo adds, "Folga" (a discretionary day off
 * that needs approval and draws on no balance), since every Brazilian statutory type is either a
 * notice, HR's, or vacation (whose requests are vacation proposals); if it cannot be added, the
 * first discretionary type the entity offers. The Lisbon one uses the annual-leave type. Periods fall on
 * weekdays. Notes and reasons are what a worker would type, in Brazilian Portuguese (European
 * Portuguese in Lisbon). The amendment pending is the `changes` part (`./changes/demo.ts`), run
 * last; the proposal waiting on HR and the request that crosses the Blackout Period come from the
 * programming group's demo.
 */
import type { DemoStory } from '../../../demo';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { type TypeFacts, typeByCode, typesOffered } from '../entitlements/absence-core';
import { ANNUAL_LEAVE_CODE } from '../entitlements/demo';
import { saveAbsenceType } from '../types';
import { anchorsOf } from '../entitlements/lots';
import { checkDraw } from '../entitlements/reservations';
import { demo as changes } from './changes/demo';
import { checkPeriods } from './common';
import { type DemoRequestInput, seedRequest } from './requests';

interface Planned {
  readonly key: string;
  readonly relationship: string;
  readonly state: DemoRequestInput['state'];
  readonly offset: number;
  readonly days: number;
  readonly note: string | null;
  readonly reason?: string;
}

const BRAZIL: readonly Planned[] = [
  { key: 'draft', relationship: 'finance-assistant', state: 'draft', offset: 20, days: 1, note: 'Mudança de apartamento.' },
  { key: 'pending-sales', relationship: 'sales-representative-2', state: 'pending', offset: 12, days: 2, note: 'Casamento de um amigo em Recife.' },
  { key: 'pending-marketing', relationship: 'marketing-analyst', state: 'pending', offset: 30, days: 3, note: 'Viagem em família.' },
  { key: 'returned', relationship: 'accountant', state: 'returned', offset: 25, days: 2, note: 'Resolver documentação do carro.' },
  { key: 'approved', relationship: 'marketing-coordinator', state: 'approved', offset: 40, days: 2, note: 'Formatura do meu irmão.' },
  { key: 'rejected', relationship: 'transferred-accountant', state: 'rejected', offset: 8, days: 3, note: 'Descanso depois do fechamento.', reason: 'Auditoria externa nessa semana.' },
  { key: 'withdrawn', relationship: 'sales-manager', state: 'withdrawn', offset: 15, days: 1, note: 'Assunto pessoal.', reason: 'Mudei os planos.' },
  { key: 'cancelled', relationship: 'finance-manager', state: 'cancelled', offset: 18, days: 2, note: 'Viagem curta.', reason: 'A viagem foi adiada.' },
  { key: 'pending-persona', relationship: 'operator', state: 'pending', offset: 10, days: 1, note: 'Levar minha mãe ao cartório.' },
  { key: 'pending-people-payroll', relationship: 'people-payroll-coordinator', state: 'pending', offset: 5, days: 1, note: 'Preciso de uma folga na sexta para a mudança.' },
  { key: 'pending-people-hr', relationship: 'hr-analyst', state: 'pending', offset: 17, days: 2, note: 'Visita à família no interior.' },
  { key: 'people-manager-past', relationship: 'people-manager', state: 'approved', offset: -32, days: 1, note: 'Compromisso pessoal.' },
  { key: 'people-manager-upcoming', relationship: 'people-manager', state: 'approved', offset: 24, days: 2, note: 'Viagem em família; Renata cobre as demandas urgentes.' },
];

const LISBON: Planned = { key: 'pending-lisbon', relationship: 'europe-representative-2', state: 'pending', offset: 21, days: 3, note: 'Viagem a Lyon para visitar a família.' };

/** The first weekday on or after a date. */
function weekday(date: LocalDate): LocalDate {
  let day = date;
  while (LocalDate.dayOfWeek(day) >= 6) day = LocalDate.addDays(day, 1);
  return day;
}

/** `days` consecutive weekdays from a date, as one period when they do not cross a weekend, else the first ones before it. */
function periodFrom(start: LocalDate, days: number): { startsOn: LocalDate; endsOn: LocalDate } {
  const first = weekday(start);
  let last = first;
  for (let count = 1; count < days; count += 1) {
    const next = LocalDate.addDays(last, 1);
    if (LocalDate.dayOfWeek(next) >= 6) break;
    last = next;
  }
  return { startsOn: first, endsOn: last };
}

const discretionary = (types: readonly TypeFacts[]): TypeFacts | undefined =>
  types.find(type => type.requestMode === 'approval' && !type.protected && type.entitlementSource.kind !== 'regime' && type.category !== 'vacation');

const DAY_OFF = 'folga';

/** The Organization's own "Folga" type, added through the types group's command; `null` when it cannot be. */
async function dayOffType(ctx: CommandContext, story: DemoStory, legalEntityId: Id): Promise<string | null> {
  try {
    await saveAbsenceType(ctx, {
      code: DAY_OFF,
      legalEntityId,
      from: story.date({ years: -1 }),
      labels: { 'pt-br': 'Folga', 'en': 'Day off', 'es': 'Día libre' },
      attributes: {
        category: 'other',
        unit: 'working_days',
        requestMode: 'approval',
        evidence: 'none',
        evidenceDocumentType: null,
        evidenceDeliveryDays: null,
        partialDays: true,
        openEnd: false,
        managerVisibility: 'category',
        protected: false,
      },
      effects: { pay: 'paid', paidFraction: null, countsAsService: true },
      active: true,
    });
    return DAY_OFF;
  }
  catch (error) {
    // Refused before it writes anything (a context without `huvela.time_off.configure`): fall back.
    if (error instanceof HuvelaError) return null;
    throw error;
  }
}

/**
 * The first of the planned period and the four weeks after it that counts, collides with nothing (a
 * holiday, another absence) and fits the balance on its first day: near the end of a year the
 * planned period may fall in a year whose entitlement does not exist yet.
 */
async function freePeriod(ctx: CommandContext, story: DemoStory, planned: Planned, relationshipId: Id, typeCode: string): Promise<{ startsOn: LocalDate; endsOn: LocalDate } | null> {
  const relationship = await anchorsOf(ctx, relationshipId);
  for (let week = 0; week < 5; week += 1) {
    const period = periodFrom(story.date({ days: planned.offset + 7 * week }), planned.days);
    try {
      const checked = await checkPeriods(ctx, { relationship, absenceTypeCode: typeCode, periods: [{ ...period, dayPart: 'full' }] });
      const draw = await checkDraw(ctx, { relationshipId, absenceTypeCode: typeCode, quantity: checked.quantity, on: period.startsOn });
      if (!draw.hasLots || draw.state !== 'shortfall') return period;
    }
    catch (error) {
      if (!(error instanceof HuvelaError)) throw error;
    }
  }
  return null;
}

async function seedOne(ctx: CommandContext, story: DemoStory, planned: Planned, typeCode: string): Promise<void> {
  const relationship = story.relationship(`relationship:${planned.relationship}`);
  const period = await freePeriod(ctx, story, planned, relationship.id, typeCode);
  if (!period) return;
  await seedRequest(ctx, {
    id: story.id(`time-off:request:${planned.key}`),
    relationshipId: relationship.id,
    absenceTypeCode: typeCode,
    periods: [{ ...period, dayPart: 'full' }],
    note: planned.note,
    state: planned.state,
    reason: planned.reason ?? null,
  });
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    // The runner's bare test context answers no relationship: nothing to ask for then.
    if (!(await people(ctx).employment(ctx, { relationshipId: story.relationship('relationship:operator').id }))) return;
    const industria = story.legalEntity('legal-entity:taruvel-industria');
    const brazilType = await dayOffType(ctx, story, industria.id)
      ?? discretionary(await typesOffered(ctx, { legalEntityId: industria.id, on: story.anchor }))?.code
      ?? null;
    if (brazilType) {
      for (const planned of BRAZIL) await seedOne(ctx, story, planned, brazilType);
    }
    const lisbon = story.legalEntity('legal-entity:taruvel-europa');
    const annual = await typeByCode(ctx, { code: ANNUAL_LEAVE_CODE, legalEntityId: lisbon.id, on: story.anchor });
    if (annual) await seedOne(ctx, story, LISBON, annual.code);
    // The amendment pending on the approved request.
    await changes.seed(ctx, story);
  },
};
