/**
 * Operation group `structure` of the `org` area through the area's entry point: success for each
 * command, typed errors, audit events, a version conflict, the tree before and after a future-dated
 * move, the structure operations all or none, the database refusing a reference across
 * Organizations, the demo share and the access cases of the routes.
 */
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  applyStructureOperations, checkPlacement, closeUnit, deactivateJob, getJob, getUnit, jobAttributeSchemas, listCostCentres, listJobs,
  orgChoices, orgSettings, registerOrgUsage, resolveStructure, saveCostCentre, saveJob, saveOrgSettings, saveUnit, unitDescendants, unitTree,
} from '../../../server/areas/org';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { loadDemo } from '../../../server/demo/runner';
import type { Context } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import unitsRoute from '../../../server/api/huvela/ui/org/units.get';
import createUnitRoute from '../../../server/api/huvela/ui/org/units.post';
import unitRoute from '../../../server/api/huvela/ui/org/units/[id].get';
import changeUnitRoute from '../../../server/api/huvela/ui/org/units/[id].patch';
import closeUnitRoute from '../../../server/api/huvela/ui/org/units/[id]/close.post';
import jobsRoute from '../../../server/api/huvela/ui/org/jobs.get';
import createJobRoute from '../../../server/api/huvela/ui/org/jobs.post';
import costCentresRoute from '../../../server/api/huvela/ui/org/cost-centres.get';
import createCostCentreRoute from '../../../server/api/huvela/ui/org/cost-centres.post';
import choicesRoute from '../../../server/api/huvela/ui/org/choices.get';
import { type TestContext, createTestContext, describeAccessCases, expectAuditEvent } from '../../support';

registerDefaults('org', orgDefaults);

const day = (text: string) => LocalDate.parse(text);
const OPENED = day('2020-01-01');

interface World {
  readonly t: TestContext;
  readonly brazil: Id;
  readonly portugal: Id;
}

async function world(t?: TestContext): Promise<World> {
  const context = t ?? await createTestContext({ permissions: 'all' });
  await ensureDefaults(context.ctx);
  const brazil = await createLegalEntity(context.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot(`org-test:${context.organization.id}`), 1),
    legalName: 'Alfa Teste Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const portugal = await createLegalEntity(context.ctx, {
    country: 'PT', taxId: '500000000', legalName: 'Alfa Europa, Lda.', currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon'),
  });
  return { t: context, brazil: brazil.id, portugal: portugal.id };
}

const unit = (ctx: Context, name: string, parentId: Id | null, extra: Record<string, unknown> = {}) =>
  saveUnit(ctx, { name, parentId, typeCode: parentId ? 'department' : 'company', validFrom: OPENED, ...extra });

/** Group → Operations → Plant; Group → Commercial. */
async function tree(ctx: Context) {
  const group = await unit(ctx, 'Grupo', null);
  const operations = await unit(ctx, 'Operações', group.id);
  const plant = await unit(ctx, 'Fábrica', operations.id, { typeCode: 'team' });
  const commercial = await unit(ctx, 'Comercial', group.id);
  return { group, operations, plant, commercial };
}

describe('Organisational Units', () => {
  it('builds the tree, depth first with siblings by name, and reads one unit with its path and children', async () => {
    const { t } = await world();
    const { group, operations, plant } = await tree(t.ctx);
    const read = await unitTree(t.ctx, { on: day('2026-11-14') });
    expect(read.units.map(node => [node.name, node.depth, node.childCount])).toEqual([
      ['Grupo', 0, 2], ['Comercial', 1, 0], ['Operações', 1, 1], ['Fábrica', 2, 0],
    ]);
    const detail = await getUnit(t.ctx, { id: plant.id, on: day('2026-11-14') });
    expect(detail.path.map(item => item.name)).toEqual(['Grupo', 'Operações']);
    expect(detail.node).toMatchObject({ typeCode: 'team', openedOn: '2020-01-01', version: 1 });
    expect((await getUnit(t.ctx, { id: operations.id })).children.map(child => child.name)).toEqual(['Fábrica']);
    expect(await unitDescendants(t.ctx, { unitIds: [group.id], on: day('2026-11-14') })).toHaveLength(4);
  });

  it('records the creation and each version in the audit trail', async () => {
    const { t } = await world();
    const group = await expectAuditEvent(t, { action: 'org.unit.created', subject: { kind: 'org_unit' } }, () => unit(t.ctx, 'Grupo', null));
    await expectAuditEvent(t, { action: 'org.unit.changed', subject: { kind: 'org_unit', id: group.id } }, () =>
      saveUnit(t.ctx, { id: group.id, name: 'Grupo Alfa', parentId: null, typeCode: 'company', validFrom: day('2025-01-01') }, { expectedVersion: 1 }));
  });

  it('shows a future-dated move only from its date, and lists it as coming up', async () => {
    const { t } = await world();
    const { operations, plant, commercial } = await tree(t.ctx);
    const moved = await saveUnit(t.ctx, { id: plant.id, name: 'Fábrica', parentId: commercial.id, typeCode: 'team', validFrom: day('2027-01-01') }, { expectedVersion: 1 });
    expect(moved.history.map(row => [row.from, row.parentName, row.scheduled])).toEqual([['2020-01-01', 'Operações', false], ['2027-01-01', 'Comercial', true]]);
    const before = await unitTree(t.ctx, { on: day('2026-12-31') });
    const after = await unitTree(t.ctx, { on: day('2027-01-01') });
    expect(before.units.find(node => node.id === plant.id)).toMatchObject({ parentId: operations.id, nextChangeOn: '2027-01-01' });
    expect(after.units.find(node => node.id === plant.id)?.parentId).toBe(commercial.id);
    expect(before.upcoming).toEqual([{ unitId: plant.id, name: 'Fábrica', on: '2027-01-01', kind: 'changes' }]);
  });

  it('lists every date the tree changes on, past and future, for the "as of" ticks', async () => {
    const { t } = await world();
    const { plant, commercial } = await tree(t.ctx);
    await saveUnit(t.ctx, { id: plant.id, name: 'Fábrica', parentId: commercial.id, typeCode: 'team', validFrom: day('2027-01-01') }, { expectedVersion: 1 });
    await saveUnit(t.ctx, { id: plant.id, name: 'Fábrica Norte', parentId: commercial.id, typeCode: 'team', validFrom: day('2028-03-01') }, { expectedVersion: 2 });
    const read = await unitTree(t.ctx, { on: day('2026-06-01') });
    expect(read.changes.map(item => item.on)).toEqual(['2020-01-01', '2027-01-01', '2028-03-01']);
    expect(read.changes[0]).toMatchObject({ opens: 4, changes: 0, closes: 0 });
    expect(read.changes[1]).toEqual({ on: '2027-01-01', opens: 0, changes: 1, closes: 0 });
    // The ticks do not depend on the date read.
    expect((await unitTree(t.ctx, { on: day('2028-06-01') })).changes).toEqual(read.changes);
  });

  it('refuses a parent that would make a unit its own ancestor, on any date of the interval', async () => {
    const { t } = await world();
    const { operations, plant, commercial } = await tree(t.ctx);
    await expect(saveUnit(t.ctx, { id: operations.id, name: 'Operações', parentId: plant.id, typeCode: 'department', validFrom: day('2026-01-01') }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.org.structure.errors.unit_cycle', details: { issues: [{ path: ['parentId'] }] } });
    // Commercial under the plant is fine until the plant moves under Commercial next year.
    await saveUnit(t.ctx, { id: plant.id, name: 'Fábrica', parentId: commercial.id, typeCode: 'team', validFrom: day('2027-01-01') }, { expectedVersion: 1 });
    await expect(saveUnit(t.ctx, { id: commercial.id, name: 'Comercial', parentId: plant.id, typeCode: 'department', validFrom: day('2026-06-01') }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.unit_cycle', params: { on: '2027-01-01' } });
  });

  it('refuses a second root, an unknown type, and a parent not open on the date', async () => {
    const { t } = await world();
    const { plant } = await tree(t.ctx);
    await expect(unit(t.ctx, 'Outro grupo', null)).rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.second_root' });
    await expect(unit(t.ctx, 'Setor', plant.id, { typeCode: 'squad' })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.org.structure.errors.unit_type_unknown' });
    await expect(unit(t.ctx, 'Antigo', plant.id, { validFrom: day('2019-01-01') })).rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.parent_not_open' });
  });

  it('keeps a subtree inside the Legal Entity its parent is restricted to', async () => {
    const { t, brazil, portugal } = await world();
    const { group } = await tree(t.ctx);
    const europe = await unit(t.ctx, 'Europa', group.id, { legalEntityId: portugal });
    await expect(unit(t.ctx, 'Vendas Brasil', europe.id, { legalEntityId: brazil })).rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.legal_entity_of_parent' });
    await expect(unit(t.ctx, 'Vendas', europe.id)).rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.legal_entity_of_parent' });
    const lisbon = await unit(t.ctx, 'Vendas Lisboa', europe.id, { legalEntityId: portugal });
    expect((await unitTree(t.ctx, { legalEntityId: brazil })).units.map(node => node.name)).not.toContain('Europa');
    await expect(checkPlacement(t.ctx, { legalEntityId: brazil, on: day('2026-11-14'), unitId: lisbon.id }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.unit_of_another_legal_entity', details: { issues: [{ path: ['unitId'] }] } });
  });

  it('needs a reason for a Correction, and refuses a stale version', async () => {
    const { t } = await world();
    const { plant, operations } = await tree(t.ctx);
    const value = { name: 'Fábrica Manaus', parentId: operations.id, typeCode: 'team', validFrom: OPENED };
    await expect(saveUnit(t.ctx, { id: plant.id, ...value, kind: 'correction' }, { expectedVersion: 1 })).rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.reason_required' });
    const corrected = await saveUnit(t.ctx, { id: plant.id, ...value, kind: 'correction', reason: 'Nome registrado errado' }, { expectedVersion: 1 });
    expect(corrected.history).toEqual([expect.objectContaining({ name: 'Fábrica Manaus', kind: 'correction', reason: 'Nome registrado errado' })]);
    await expect(saveUnit(t.ctx, { id: plant.id, ...value, name: 'Atrasado' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('closes a unit only when nothing sits under it and nothing points at it', async () => {
    const { t } = await world();
    const { operations, plant } = await tree(t.ctx);
    await expect(closeUnit(t.ctx, { id: operations.id, on: day('2026-12-01') }, { expectedVersion: 1 })).rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.unit_has_children' });
    const undo = registerOrgUsage('test', async (_ctx, question) => question.subject === 'unit' ? question.ids.map(id => ({ id, labelKey: 'huvela.test.assignments', count: 3 })) : []);
    try {
      await expect(closeUnit(t.ctx, { id: plant.id, on: day('2026-12-01') }, { expectedVersion: 1 })).rejects.toMatchObject({
        code: 'domain_rule_violated', i18nKey: 'huvela.org.structure.errors.unit_in_use', params: { count: '3' },
      });
    }
    finally {
      undo();
    }
    const closed = await expectAuditEvent(t, { action: 'org.unit.closed', subject: { kind: 'org_unit', id: plant.id } }, () =>
      closeUnit(t.ctx, { id: plant.id, on: day('2026-12-01') }, { expectedVersion: 1 }));
    expect(closed.closedOn).toBe('2026-12-01');
    expect((await unitTree(t.ctx, { on: day('2026-12-01') })).units.map(node => node.name)).not.toContain('Fábrica');
    expect((await resolveStructure(t.ctx, { on: day('2026-12-01'), unitIds: [plant.id] })).units[plant.id]).toMatchObject({ label: 'Fábrica', standing: 'ended' });
  });
});

describe('the structure operations', () => {
  it('apply create, rename, move and close on one date', async () => {
    const { t } = await world();
    const { operations, plant, commercial } = await tree(t.ctx);
    const result = await applyStructureOperations(t.ctx, {
      effectiveDate: day('2027-03-01'),
      operations: [
        { op: 'create', ref: 'logistics', name: 'Logística', typeCode: 'department', parentId: operations.id },
        { op: 'move', unitId: plant.id, parentRef: 'logistics' },
        { op: 'rename', unitId: commercial.id, name: 'Comercial e Marketing' },
      ],
    });
    const after = await unitTree(t.ctx, { on: day('2027-03-01') });
    expect(after.units.find(node => node.id === plant.id)?.parentId).toBe(result.created.logistics);
    expect(after.units.find(node => node.id === commercial.id)?.name).toBe('Comercial e Marketing');
    expect((await unitTree(t.ctx, { on: day('2027-02-28') })).units.map(node => node.name)).not.toContain('Logística');
  });

  it('apply all or none, naming the operation that failed', async () => {
    const { t } = await world();
    const { operations, plant, commercial } = await tree(t.ctx);
    await expect(applyStructureOperations(t.ctx, {
      effectiveDate: day('2027-03-01'),
      operations: [
        { op: 'rename', unitId: commercial.id, name: 'Comercial e Marketing' },
        { op: 'move', unitId: operations.id, parentId: plant.id },
      ],
    })).rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.unit_cycle', details: { operation: 1 }, params: { operation: '2' } });
    const after = await unitTree(t.ctx, { on: day('2027-03-01') });
    expect(after.units.find(node => node.id === commercial.id)?.name).toBe('Comercial');
  });
});

describe('Cost Centres', () => {
  it('are created and listed with their restriction, and a code is unique per Organization', async () => {
    const { t, brazil } = await world();
    const admin = await expectAuditEvent(t, { action: 'org.cost_centre.created', subject: { kind: 'org_cost_centre' } }, () =>
      saveCostCentre(t.ctx, { code: 'cc-100', name: 'Administração', legalEntityId: brazil, activeFrom: OPENED }));
    expect(admin).toMatchObject({ code: 'CC-100', legalEntityName: 'Alfa Teste Ltda.', active: true, version: 1 });
    await expect(saveCostCentre(t.ctx, { code: 'CC-100', name: 'Outro', activeFrom: OPENED })).rejects.toMatchObject({
      code: 'domain_rule_violated', i18nKey: 'huvela.org.structure.errors.duplicate_cost_centre_code', details: { issues: [{ path: ['code'] }] },
    });
    const child = await saveCostCentre(t.ctx, { code: 'CC-110', name: 'Compras', parentId: admin.id, legalEntityId: brazil, activeFrom: OPENED });
    await expect(saveCostCentre(t.ctx, { id: admin.id, code: 'CC-100', name: 'Administração', parentId: child.id }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.cost_centre_cycle' });
    expect((await listCostCentres(t.ctx, {})).map(item => [item.code, item.parentCode])).toEqual([['CC-100', null], ['CC-110', 'CC-100']]);
  });

  it('cannot end while a unit takes it as its default or something points at it', async () => {
    const { t } = await world();
    const centre = await saveCostCentre(t.ctx, { code: 'CC-200', name: 'Comercial', activeFrom: OPENED });
    const group = await unit(t.ctx, 'Grupo', null, { defaultCostCentreId: centre.id });
    await expect(saveCostCentre(t.ctx, { id: centre.id, code: 'CC-200', name: 'Comercial', activeUntil: day('2026-12-01') }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.cost_centre_default_of_unit' });
    await saveUnit(t.ctx, { id: group.id, name: 'Grupo', parentId: null, typeCode: 'company', validFrom: day('2026-11-01') }, { expectedVersion: 1 });
    const undo = registerOrgUsage('test', async (_ctx, question) => question.subject === 'cost_centre' ? [{ id: question.ids[0]!, labelKey: 'huvela.test.allocations', count: 1 }] : []);
    try {
      await expect(saveCostCentre(t.ctx, { id: centre.id, code: 'CC-200', name: 'Comercial', activeUntil: day('2026-12-01') }, { expectedVersion: 1 }))
        .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.cost_centre_in_use' });
    }
    finally {
      undo();
    }
    const ended = await saveCostCentre(t.ctx, { id: centre.id, code: 'CC-200', name: 'Comercial', activeUntil: day('2026-12-01') }, { expectedVersion: 1 });
    expect(ended).toMatchObject({ activeUntil: '2026-12-01', version: 2 });
  });

  it('checks a Cost Allocation: fractions summing to 1, centres usable for the Legal Entity', async () => {
    const { t, brazil, portugal } = await world();
    const home = await saveCostCentre(t.ctx, { code: 'CC-1', name: 'Brasil', legalEntityId: brazil, activeFrom: OPENED });
    const lisbon = await saveCostCentre(t.ctx, { code: 'CC-2', name: 'Lisboa', legalEntityId: portugal, activeFrom: OPENED });
    const shared = await saveCostCentre(t.ctx, { code: 'CC-3', name: 'Compartilhado', activeFrom: OPENED });
    const on = day('2026-11-14');
    await expect(checkPlacement(t.ctx, { legalEntityId: brazil, on, costAllocation: [{ costCentreId: home.id, share: '0.60' }, { costCentreId: shared.id, share: '0.4' }] }))
      .resolves.toEqual({ costAllocation: [{ costCentreId: home.id, share: '0.6' }, { costCentreId: shared.id, share: '0.4' }] });
    await expect(checkPlacement(t.ctx, { legalEntityId: brazil, on, costAllocation: [{ costCentreId: home.id, share: '0.5' }] }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.allocation_sum_not_one' });
    await expect(checkPlacement(t.ctx, { legalEntityId: brazil, on, costAllocation: [{ costCentreId: lisbon.id, share: '1' }] }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.cost_centre_of_another_legal_entity', details: { issues: [{ path: ['costAllocation', '0'] }] } });
  });

  it('is refused by the database when it points at another Organization\'s centre', async () => {
    const { t } = await world();
    const other = await t.otherOrganization({ permissions: 'all' });
    const foreign = await saveCostCentre(other.ctx, { code: 'CC-9', name: 'Alheio', activeFrom: OPENED });
    await expect(t.db.execute(sql`
      insert into "huvela"."org_cost_centre" (id, organization_id, code, name, parent_id, active_from)
      values (gen_random_uuid(), ${t.organization.id}, 'CC-X', 'Cruzado', ${foreign.id}, '2020-01-01')
    `)).rejects.toThrow();
  });
});

describe('Jobs', () => {
  it('keeps a history of versions, and a Function references only a Job usable as one', async () => {
    const { t, brazil } = await world();
    const operator = await expectAuditEvent(t, { action: 'org.job.created', subject: { kind: 'org_job' } }, () =>
      saveJob(t.ctx, { code: 'ope-01', title: 'Operador', validFrom: OPENED }));
    const leader = await saveJob(t.ctx, { code: 'LID-01', title: 'Líder de Turno', usableAsFunction: true, validFrom: OPENED });
    const retitled = await saveJob(t.ctx, { id: operator.id, code: 'OPE-01', title: 'Operador de Produção', validFrom: day('2027-01-01') }, { expectedVersion: 1 });
    expect(retitled.history.map(row => [row.title, row.from, row.scheduled])).toEqual([['Operador', '2020-01-01', false], ['Operador de Produção', '2027-01-01', true]]);
    expect((await getJob(t.ctx, { id: operator.id, on: day('2026-11-14') })).current).toMatchObject({ title: 'Operador', nextChangeOn: '2027-01-01' });
    expect((await listJobs(t.ctx, { usableAsFunction: true })).map(job => job.code)).toEqual(['LID-01']);
    const on = day('2026-11-14');
    await expect(checkPlacement(t.ctx, { legalEntityId: brazil, on, jobId: operator.id, functionJobId: leader.id })).resolves.toEqual({ costAllocation: null });
    await expect(checkPlacement(t.ctx, { legalEntityId: brazil, on, jobId: leader.id, functionJobId: operator.id }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.job_not_usable_as_function', details: { issues: [{ path: ['functionJobId'] }] } });
    await expect(saveJob(t.ctx, { code: 'OPE-01', title: 'Duplicado', validFrom: OPENED })).rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.duplicate_job_code' });
  });

  it('accepts no pack attributes where the pack keeps none (generic)', async () => {
    const { t } = await world();
    const schemas = await jobAttributeSchemas(t.ctx, {});
    expect(schemas.packs.map(pack => [pack.pack, pack.schema.fields.length])).toEqual(expect.arrayContaining([['generic', 0]]));
    await expect(saveJob(t.ctx, { code: 'X-1', title: 'Analista', packData: { generic: { level: '3' } }, validFrom: OPENED }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.org.structure.errors.attribute_unknown', details: { issues: [{ path: ['packData', 'generic', 'level'] }] } });
    await expect(saveJob(t.ctx, { code: 'X-2', title: 'Analista', packData: { jp: { grade: 'A' } }, validFrom: OPENED }))
      .rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.attribute_pack_not_used' });
  });

  it('is deactivated only while nothing points at it', async () => {
    const { t } = await world();
    const job = await saveJob(t.ctx, { code: 'ADM-01', title: 'Assistente', validFrom: OPENED });
    const undo = registerOrgUsage('test', async (_ctx, question) => question.subject === 'job' ? [{ id: question.ids[0]!, labelKey: 'huvela.test.assignments', count: 2 }] : []);
    try {
      await expect(deactivateJob(t.ctx, { id: job.id, on: day('2026-12-01') }, { expectedVersion: 1 })).rejects.toMatchObject({ i18nKey: 'huvela.org.structure.errors.job_in_use' });
    }
    finally {
      undo();
    }
    await deactivateJob(t.ctx, { id: job.id, on: day('2026-12-01') }, { expectedVersion: 1 });
    expect(await listJobs(t.ctx, { on: day('2026-12-01') })).toEqual([]);
    expect(await listJobs(t.ctx, { on: day('2026-12-01'), includeInactive: true })).toHaveLength(1);
  });
});

describe('the design settings', () => {
  it('default to unit-head reporting, and raise the revision on every edit of the tree', async () => {
    const { t } = await world();
    expect(await orgSettings(t.ctx, {})).toEqual({ defaultReportingMode: 'unit_head', positionManagement: false, designRevision: 0, version: 0 });
    await unit(t.ctx, 'Grupo', null);
    const saved = await saveOrgSettings(t.ctx, { defaultReportingMode: 'explicit' }, { expectedVersion: 1 });
    expect(saved).toMatchObject({ defaultReportingMode: 'explicit', version: 2 });
    expect((await orgSettings(t.ctx, {})).designRevision).toBeGreaterThan(0);
  });
});

describe('the demo story', () => {
  it('seeds the group\'s tree over three Legal Entities, its Cost Centres and Jobs, with history', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'country', demo: null }, { module: 'org', demo: orgDemo }] });
    const anchor = day('2026-11-14');
    const read = await unitTree(t.ctx, { on: anchor });
    expect(read.units).toHaveLength(15);
    expect(read.units[0]).toMatchObject({ name: 'Grupo Taruvel', depth: 0 });
    expect(read.units.filter(node => node.legalEntityName !== null).map(node => node.name).sort()).toEqual(['Logística', 'Vendas Europa']);
    expect(read.upcoming.map(item => item.kind)).toEqual(expect.arrayContaining(['opens', 'changes']));
    const people = read.units.find(node => node.name === 'Pessoas')!;
    expect((await getUnit(t.ctx, { id: people.id })).history.map(row => row.name)).toEqual(['Recursos Humanos', 'Pessoas']);
    const centres = await listCostCentres(t.ctx, {});
    expect(centres).toHaveLength(6);
    expect(centres.filter(centre => centre.legalEntityId !== null)).toHaveLength(6);
    const jobs = await listJobs(t.ctx, { on: anchor });
    expect(jobs.length).toBeGreaterThanOrEqual(16);
    expect(jobs.filter(job => job.usableAsFunction).map(job => job.title)).toEqual(['Líder de Turno']);
    const choices = await orgChoices(t.ctx, { on: anchor });
    expect(choices.units).toHaveLength(15);
  });
});

describe('the routes', () => {
  it('create a unit and change it with If-Match, with typed errors for invalid input', async () => {
    const { t } = await world();
    const created = await t.request<{ id: string; version: number }>(createUnitRoute, {
      method: 'POST', body: { name: 'Grupo', parentId: null, typeCode: 'company', validFrom: '2020-01-01' },
    });
    expect(created).toMatchObject({ status: 201, body: { version: 1 } });
    const changed = await t.request(changeUnitRoute, {
      method: 'PATCH',
      params: { id: created.body.id },
      body: { name: 'Grupo Alfa', parentId: null, typeCode: 'company', validFrom: '2026-01-01' },
      headers: { 'if-match': '"1"' },
    });
    expect(changed).toMatchObject({ status: 200, body: { version: 2 } });
    const invalid = await t.request(createUnitRoute, { method: 'POST', body: { name: '', parentId: null, typeCode: 'company', validFrom: '2020-01-01' } });
    expect(invalid.status).toBe(400);
  });
});

const arrangeTree = async (t: TestContext) => {
  await world(t);
  return tree(t.ctx);
};

describeAccessCases({
  name: 'GET /api/huvela/ui/org/units',
  route: unitsRoute,
  arrange: async (t) => {
    await arrangeTree(t);
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { units: [] } }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/org/units/[id]',
  route: unitRoute,
  arrange: async (t) => {
    const { plant } = await arrangeTree(t);
    return { params: { id: plant.id } };
  },
});

describeAccessCases({
  name: 'PATCH /api/huvela/ui/org/units/[id]',
  route: changeUnitRoute,
  arrange: async (t) => {
    const { plant, operations } = await arrangeTree(t);
    return { method: 'PATCH', params: { id: plant.id }, body: { name: 'Fábrica Nova', parentId: operations.id, typeCode: 'team', validFrom: '2026-01-01' } };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/org/units/[id]/close',
  route: closeUnitRoute,
  arrange: async (t) => {
    const { plant } = await arrangeTree(t);
    return { method: 'POST', params: { id: plant.id }, body: { on: '2026-12-01' } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/org/jobs',
  route: jobsRoute,
  arrange: async (t) => {
    await world(t);
    await saveJob(t.ctx, { code: 'OPE-01', title: 'Operador', validFrom: OPENED });
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: [] }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/org/jobs',
  route: createJobRoute,
  arrange: async () => ({ method: 'POST', body: { code: 'OPE-01', title: 'Operador', validFrom: '2020-01-01' } }),
  anotherOrganization: response => expect(response.status).toBe(201),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/org/cost-centres',
  route: costCentresRoute,
  arrange: async (t) => {
    await saveCostCentre(t.ctx, { code: 'CC-1', name: 'Administração', activeFrom: OPENED });
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: [] }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/org/cost-centres',
  route: createCostCentreRoute,
  arrange: async () => ({ method: 'POST', body: { code: 'CC-1', name: 'Administração' } }),
  anotherOrganization: response => expect(response.status).toBe(201),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/org/choices',
  route: choicesRoute,
  arrange: async (t) => {
    await arrangeTree(t);
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { units: [], jobs: [], costCentres: [] } }),
});
