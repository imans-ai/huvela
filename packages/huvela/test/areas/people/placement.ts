/**
 * Test arrangements for hires, which require the four placement groups: a small
 * structure per Organization (one unrestricted root unit with its default Cost Centre, a Job and a
 * Job usable as a Function) and an Establishment per Legal Entity, and `placementFacts`, the `facts`
 * a draft carries to place the person there. Every helper is idempotent per Organization and Legal
 * Entity, so a test calls it before each hire.
 */
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { type FactGroup, factGroup, registerFactGroup } from '../../../server/areas/people/ports';
import { saveCostCentre, saveJob, saveUnit } from '../../../server/areas/org';
import type { Id } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createEstablishment, getLegalEntity } from '../../../server/kernel/structure';
import { LocalDate } from '../../../server/kernel/time';
import type { TestContext } from '../../support';

registerDefaults('org', orgDefaults);

/** The day the test structure opens: before every test hire. */
export const OPENED = LocalDate.parse('2000-01-01');

export interface PlacementStructure {
  readonly unitId: Id;
  readonly jobId: Id;
  readonly functionJobId: Id;
  readonly costCentreId: Id;
}

const structures = new Map<string, Promise<PlacementStructure>>();
const establishments = new Map<string, Promise<Id>>();

/** The Organization's test structure, made on first use. */
export function placementStructure(t: TestContext): Promise<PlacementStructure> {
  const key = t.organization.id;
  if (!structures.has(key)) {
    structures.set(key, (async () => {
      await ensureDefaults(t.ctx);
      const centre = await saveCostCentre(t.ctx, { code: 'CC-ADM', name: 'Administração', activeFrom: OPENED });
      const unit = await saveUnit(t.ctx, { name: 'Grupo Teste', parentId: null, typeCode: 'company', defaultCostCentreId: centre.id, validFrom: OPENED });
      const job = await saveJob(t.ctx, { code: 'ANA-01', title: 'Analista', validFrom: OPENED });
      const leader = await saveJob(t.ctx, { code: 'LID-01', title: 'Líder de Turno', usableAsFunction: true, validFrom: OPENED });
      return { unitId: unit.id, jobId: job.id, functionJobId: leader.id, costCentreId: centre.id };
    })());
  }
  return structures.get(key)!;
}

/** The test Establishment of a Legal Entity, made on first use. */
export function testEstablishment(t: TestContext, legalEntityId: Id): Promise<Id> {
  const key = `${t.organization.id}:${legalEntityId}`;
  if (!establishments.has(key)) {
    establishments.set(key, (async () => {
      const entity = await getLegalEntity(t.ctx, { id: legalEntityId });
      const place = await createEstablishment(t.ctx, { legalEntityId, registrationNumber: entity.taxId, headOffice: true, openedOn: OPENED, name: `Sede ${entity.legalName}` });
      return place.id;
    })());
  }
  return establishments.get(key)!;
}

/**
 * The `facts` of a hire placed in the test structure (the unit's default Cost Centre, the head of
 * the unit, the standard working-time schedule), with any group replaced. Because `base_pay` is
 * registered, a hire on payroll also requires base pay: a monthly amount, read in the
 * Legal Entity's currency, on its default Pay Schedule.
 */
export async function placementFacts(t: TestContext, legalEntityId: Id, replace: Readonly<Record<string, unknown>> = {}): Promise<Record<string, unknown>> {
  const structure = await placementStructure(t);
  return {
    'work_setting': { establishmentId: await testEstablishment(t, legalEntityId), arrangement: 'on_site' },
    'assignment': { unitId: structure.unitId, jobId: structure.jobId },
    'cost_allocation': {},
    'reporting_line': { mode: 'unit_head' },
    'base_pay': { amount: '3500.00', payUnit: 'monthly' },
    // The Working-time Arrangement: an empty value takes the Organization's standard schedule.
    'worktime.arrangement': {},
    ...replace,
  };
}

/**
 * Registers a stand-in for a fact group (a pay group held in memory) in place of the one the
 * composition registered (`base_pay` is the `pay` area's); the returned undo puts
 * the original back.
 */
export function replaceFactGroup<V>(stand: FactGroup<V>): () => void {
  const original = factGroup(stand.id);
  if (original) registerFactGroup(original)();
  const undo = registerFactGroup(stand);
  return () => {
    undo();
    if (original) registerFactGroup(original);
  };
}
