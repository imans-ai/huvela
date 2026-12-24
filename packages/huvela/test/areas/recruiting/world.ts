/**
 * The fictional Organization the recruiting tests share: two Legal Entities, a plant with a
 * production line and a sales unit, two Jobs, a plant manager who heads the plant, an operator on
 * the line who reports to her, a sales manager, a recruiting lead holding the `recruiting.lead`
 * profile and a recruiter whose Grant covers the first Legal Entity.
 */
import type { PermissionCode } from '@imans/app-kit';
import { saveJob, saveUnit } from '../../../server/areas/org';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { defaults as recruitingDefaults } from '../../../server/areas/recruiting/defaults';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import type { Id } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { type Clock, LocalDate } from '../../../server/kernel/time';
import { type TestContext, accessAdministrator, createTestContext, grantFor, linkFor, testLegalEntities } from '../../support';

registerDefaults('access', accessDefaults);
registerDefaults('org', orgDefaults);
if (recruitingDefaults) registerDefaults('recruiting', recruitingDefaults);

export const START = LocalDate.parse('2020-01-02');

export const RECRUITER_CAPABILITIES = [
  'huvela.recruiting.view',
  'huvela.recruiting.manage',
  'huvela.recruiting.requisitions_manage',
  'huvela.recruiting.configure',
] as const;

const MANAGER_PERMISSIONS: readonly PermissionCode[] = ['huvela.recruiting.requisitions_request', 'huvela.recruiting.participate', 'huvela.team.use', 'huvela.self.use'];

export interface Someone {
  readonly personId: Id;
  readonly relationshipId: Id;
}

export interface RecruitingWorld {
  readonly t: TestContext;
  readonly le: Id;
  readonly other: Id;
  readonly units: { readonly group: Id; readonly plant: Id; readonly line: Id; readonly sales: Id };
  readonly jobs: { readonly operator: Id; readonly seller: Id };
  readonly marta: Someone;
  readonly joao: Someone;
  readonly bia: Someone;
  readonly lia: Someone;
  readonly rui: Someone;
  /** The plant manager: heads the plant, João reports to her. */
  readonly manager: TestContext;
  /** The sales manager. */
  readonly salesManager: TestContext;
  /** Holds the recruiting lead profile over the first Legal Entity. */
  readonly lead: TestContext;
  /** A recruiter whose Grant covers the first Legal Entity. */
  readonly recruiter: TestContext;
  /** João, an operator with no Grant. */
  readonly operator: TestContext;
}

/** A user linked to a Person, with the Host Permissions given. */
export async function userFor(t: TestContext, id: string, personId: Id, permissions: readonly PermissionCode[] | 'all'): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions });
  await linkFor(t, user, personId);
  return user;
}

export async function recruitingWorld(options: { clock?: Clock } = {}): Promise<RecruitingWorld> {
  const t = await createTestContext({ permissions: 'all', ...(options.clock ? { clock: options.clock } : {}) });
  await ensureDefaults(t.ctx);
  // The arranging user: a Grant over everyone, confidential Openings included.
  await grantFor(t, t, { capabilities: [...RECRUITER_CAPABILITIES, 'huvela.recruiting.confidential_view'] });
  const [le, other] = await testLegalEntities(t, 2);
  const group = await saveUnit(t.ctx, { name: 'Grupo Exemplo', parentId: null, typeCode: 'company', validFrom: START });
  const plant = await saveUnit(t.ctx, { name: 'Fábrica', parentId: group.id, typeCode: 'department', validFrom: START });
  const line = await saveUnit(t.ctx, { name: 'Linha 1', parentId: plant.id, typeCode: 'department', validFrom: START });
  const sales = await saveUnit(t.ctx, { name: 'Vendas', parentId: group.id, typeCode: 'department', validFrom: START });
  for (const [unit, parent] of [[group.id, null], [plant.id, group.id], [line.id, plant.id], [sales.id, group.id]] as const) t.people.setUnitParent(unit, parent);
  const operatorJob = await saveJob(t.ctx, { code: 'OPE-01', title: 'Operador(a) de Produção', validFrom: START });
  const sellerJob = await saveJob(t.ctx, { code: 'VEN-01', title: 'Representante Comercial', validFrom: START });
  const marta = t.people.addRelationship({ name: 'Marta Gestora', legalEntityId: le!, start: START, unitIds: [plant.id] });
  const joao = t.people.addRelationship({ name: 'João Operador', legalEntityId: le!, start: START, managerId: marta.relationshipId, unitIds: [line.id] });
  const bia = t.people.addRelationship({ name: 'Bia Vendas', legalEntityId: le!, start: START, unitIds: [sales.id] });
  const lia = t.people.addRelationship({ name: 'Lia Recrutamento', legalEntityId: le!, start: START, unitIds: [group.id] });
  const rui = t.people.addRelationship({ name: 'Rui Recrutador', legalEntityId: le!, start: START, unitIds: [group.id] });
  t.people.setUnitHead(plant.id, marta.relationshipId);
  t.people.setUnitHead(sales.id, bia.relationshipId);
  const manager = await userFor(t, 'marta', marta.personId, MANAGER_PERMISSIONS);
  const salesManager = await userFor(t, 'bia', bia.personId, MANAGER_PERMISSIONS);
  const operator = await userFor(t, 'joao', joao.personId, ['huvela.recruiting.participate', 'huvela.recruiting.view', 'huvela.self.use']);
  const lead = await userFor(t, 'lia', lia.personId, 'all');
  const admin = await accessAdministrator(t);
  const leadProfile = (await listProfiles(admin.ctx, {})).find(item => item.key === 'recruiting.lead')!;
  await grantAccess(admin.ctx, { userId: lead.session.user.id, profileId: leadProfile.id, legalEntityIds: [le!], justification: null, reason: 'Recruiting lead' });
  const recruiter = await userFor(t, 'rui', rui.personId, 'all');
  await grantFor(t, recruiter, { capabilities: [...RECRUITER_CAPABILITIES], legalEntityIds: [le!] });
  return {
    t,
    le: le!,
    other: other!,
    units: { group: group.id, plant: plant.id, line: line.id, sales: sales.id },
    jobs: { operator: operatorJob.id, seller: sellerJob.id },
    marta,
    joao,
    bia,
    lia,
    rui,
    manager,
    salesManager,
    lead,
    recruiter,
    operator,
  };
}

/** The terms of a requisition for operators on the line. */
export const operatorsTerms = (world: RecruitingWorld, overrides: Record<string, unknown> = {}) => ({
  title: 'Operadores de produção',
  justification: 'Novo turno da linha 1',
  legalEntityId: world.le,
  unitId: world.units.line,
  jobId: world.jobs.operator,
  kind: 'new' as const,
  slots: 3,
  budgetMin: '2000.00',
  budgetMax: '2600.00',
  currency: 'EUR',
  payPeriod: 'month' as const,
  ...overrides,
});
