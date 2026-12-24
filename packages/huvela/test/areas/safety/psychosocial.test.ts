import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { psychosocial, saveProfessional } from '../../../server/areas/safety';
import { storeDocument } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { newId } from '../../../server/kernel/ids';
import { myAdmissions, organizationMinimum, submitAnswers } from '../../../server/kernel/questionnaire';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';
import { testEstablishment } from '../people/placement';

const manage = 'huvela.safety.psychosocial_manage';
const summary = 'huvela.safety.psychosocial_summary';
const on = LocalDate.parse('2025-01-01');
const template = { title: 'Work organization', items: [{ id: 'pace', text: 'The pace of work is manageable', factor: 'workload', direction: 'ascending', bands: ['unfavourable', 'favourable'] }] };
registerDefaults('documents', documentDefaults);

async function world() {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: [manage, 'huvela.documents.manage', 'huvela.documents.view'], dataClasses: ['directory', 'employment'] });
  const [entity] = await testLegalEntities(t, 1);
  const establishmentId = await testEstablishment(t, entity!);
  const professional = await saveProfessional(t.ctx, { name: 'Avery Example', council: 'Council', jurisdiction: 'Example', number: '123', from: on });
  const scope = { kind: 'establishment' as const, id: establishmentId };
  return { t, entity: entity!, establishmentId, scope, professionalId: professional.id };
}

it('merges small branches upward, freezes the cut and never shows results below the minimum', async () => {
  const { t, entity, establishmentId, scope, professionalId } = await world();
  const parent = newId();
  const units = [newId(), newId(), newId()];
  t.people.setUnitParent(parent, null);
  for (const unit of units) t.people.setUnitParent(unit, parent);
  const respondents = [];
  for (const [index, unit] of units.entries()) {
    for (let n = 0; n < (index === 0 ? 10 : 5); n += 1) {
      const user = await t.asUser({ id: `psy-${index}-${n}` }, { permissions: ['huvela.self.use'] });
      const { personId } = t.people.addRelationship({ name: 'Fictional respondent', legalEntityId: entity, establishmentId, unitIds: [unit], start: on });
      await linkFor(t, user, personId);
      respondents.push(user);
    }
  }
  const plan = await psychosocial.planAssessment(t.ctx, { title: 'Plant', scope, professionalId, method: 'survey', template });
  const opened = await expectAuditEvent(t, { action: 'safety.psychosocial.opened' }, () => psychosocial.openCollection(t.ctx, { assessmentId: plan.id }));
  expect(opened).toMatchObject({ state: 'collecting', method: 'survey' });
  const detail = await psychosocial.assessment(t.ctx, { assessmentId: plan.id });
  expect(detail.groups.map(group => group.unitId).sort()).toEqual([units[0], parent].sort());
  await expect(psychosocial.openCollection(t.ctx, { assessmentId: plan.id })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  for (const [index, user] of respondents.slice(0, 14).entries()) {
    const [admission] = await myAdmissions(user.ctx, {});
    expect(admission).toMatchObject({ identityMode: 'anonymous', about: null });
    await submitAnswers(user.ctx, { admissionId: admission!.id, answers: { pace: index % 2 + 1 } });
  }
  await expect(psychosocial.closeCollection(t.ctx, { assessmentId: plan.id }, { expectedVersion: plan.version })).rejects.toMatchObject({ code: 'version_conflict' });
  await psychosocial.closeCollection(t.ctx, { assessmentId: plan.id }, { expectedVersion: opened.version });
  const closed = await psychosocial.assessment(t.ctx, { assessmentId: plan.id });
  expect(closed.groups).toEqual(detail.groups);
  expect(closed.results).toHaveLength(2);
  expect(closed.results.filter(group => group.participation !== null)).toHaveLength(0);
  expect(closed.results.every(group => Object.keys(group.factors).length === 0)).toBe(true);
});

it('refuses unsafe templates and uses qualitative evidence when the cohort is too small', async () => {
  const { t, scope, professionalId } = await world();
  const input = { title: 'Small site', scope, professionalId, method: 'survey' as const, template };
  await expect(psychosocial.planAssessment(t.ctx, { ...input, template: { ...template, items: [{ ...template.items[0], type: 'text' }] } })).rejects.toMatchObject({ code: 'invalid_input' });
  const plan = await psychosocial.planAssessment(t.ctx, input);
  expect(await psychosocial.openCollection(t.ctx, { assessmentId: plan.id })).toMatchObject({ method: 'qualitative', state: 'collecting' });
  await expect(psychosocial.closeCollection(t.ctx, { assessmentId: plan.id })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'psychosocial_document_required' } });
});

it('records only scope findings with evidence and shares only the released summary within scope', async () => {
  const { t, scope, entity, professionalId } = await world();
  await ensureDefaults(t.ctx);
  const manager = await t.asUser({ id: 'psychosocial-manager' }, { permissions: [summary] });
  const outsider = await t.asUser({ id: 'psychosocial-outsider' }, { permissions: [summary] });
  await grantFor(t, manager, { capabilities: [summary], legalEntityIds: [entity], dataClasses: [] });
  const [other, second] = await testLegalEntities(t, 2);
  const outside = [other, second].find(id => id && id !== entity)!;
  await grantFor(t, outsider, { capabilities: [summary], legalEntityIds: [outside], dataClasses: [] });
  const { id: assessmentId } = await psychosocial.planAssessment(t.ctx, { title: 'Observation', scope, professionalId, method: 'qualitative' });
  const input = { assessmentId };
  expect(await psychosocial.listAssessments(manager.ctx, { audience: 'summary' })).toEqual([]);
  await expect(psychosocial.releaseSummary(t.ctx, { ...input, text: 'Too early' })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  await psychosocial.openCollection(t.ctx, input);
  const file = { name: 'observation.html', bytes: new TextEncoder().encode('<p>Shift handover observations.</p>'), generated: 'text/html' as const };
  const person = t.people.addRelationship({ legalEntityId: entity, name: 'Fictional worker', start: on });
  const personal = await storeDocument(t.ctx, { personId: person.personId, legalEntityId: entity, type: 'other', dataClass: 'employment', file });
  await expect(psychosocial.attachEvidence(t.ctx, { ...input, kind: 'document', referenceId: personal.id })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  const document = await storeDocument(t.ctx, { legalEntityId: entity, type: 'other', dataClass: 'employment', file });
  const ref = await psychosocial.attachEvidence(t.ctx, { ...input, kind: 'document', referenceId: document.id });
  await psychosocial.closeCollection(t.ctx, input);
  const finding = { factor: 'workload', level: 'Moderate', basis: 'Review shift handover', evidenceIds: [ref.id] };
  const personalFinding = { ...finding, personId: person.personId };
  await expect(psychosocial.recordConclusion(t.ctx, { ...input, conclusions: [personalFinding] })).rejects.toMatchObject({ code: 'invalid_input' });
  await expectAuditEvent(t, { action: 'safety.psychosocial.conclusion_recorded' }, () => psychosocial.recordConclusion(t.ctx, { ...input, conclusions: [finding] }));
  await expect(psychosocial.releaseSummary(t.ctx, { ...input, text: 'Adjust the handover', actionIds: [person.personId] })).rejects.toMatchObject({ code: 'invalid_input' });
  await expectAuditEvent(t, { action: 'safety.psychosocial.summary_released' }, () => psychosocial.releaseSummary(t.ctx, { ...input, text: 'Adjust the handover' }));
  expect(await psychosocial.releasedSummary(manager.ctx, input)).toMatchObject({ conclusions: [{ factor: 'workload', level: 'Moderate' }], summary: { text: 'Adjust the handover' } });
  await expect(psychosocial.releasedSummary(outsider.ctx, input)).rejects.toMatchObject({ code: 'no_access' });
  await expect(psychosocial.assessment(manager.ctx, input)).rejects.toMatchObject({ code: 'no_permission' });
  expect(await psychosocial.listAssessments(manager.ctx, { audience: 'summary' })).toMatchObject([{ id: assessmentId }]);
  const storedColumns = await t.db.execute(sql`select column_name from information_schema.columns where table_schema = 'huvela' and table_name like 'safety_psychosocial_%'`);
  expect(storedColumns.rows.length).toBeGreaterThan(0);
  expect(storedColumns.rows.some(row => /person|relationship|respondent|admission|answer/.test(String(row.column_name)))).toBe(false);
});

it('lets the Organization change only its psychosocial caller floor', async () => {
  const { t } = await world();
  const before = await organizationMinimum(t.ctx, { family: 'survey' });
  await expect(psychosocial.setMinimum(t.ctx, { minimum: 4, reason: 'Small sites' })).rejects.toMatchObject({ code: 'invalid_input' });
  await expectAuditEvent(t, { action: 'safety.psychosocial.minimum_changed' }, () => psychosocial.setMinimum(t.ctx, { minimum: 5, reason: 'Reviewed with the committee' }));
  expect(await organizationMinimum(t.ctx, { family: 'survey' })).toEqual(before);
});
