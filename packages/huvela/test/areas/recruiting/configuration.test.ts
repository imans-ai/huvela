/**
 * Operation group `configuration` of the `recruiting` area through the area's entry point: the
 * settings with their defaults and version, Pipeline Templates checked as pipelines, close reasons
 * with their outcome and class and the starter ones, the confirmation of retention periods, the one
 * read of the configuration, typed errors and audit events; the Processing Registry declarations
 * and the reference profiles the area ships.
 */
import { describe, expect, it } from 'vitest';
import {
  STARTER_CLOSE_REASONS, confirmRetentionPeriods, recruitingConfiguration, saveCloseReason, savePipelineTemplate, saveSettings,
} from '../../../server/areas/recruiting';
import { privacyDeclarations } from '../../../server/composition';
import { listProfiles } from '../../../server/kernel/access';
import { HuvelaError } from '../../../server/kernel/errors';
import { accessAdministrator, auditEventsOf, expectAuditEvent } from '../../support';
import { recruitingWorld } from './world';

const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  }
  catch (error) {
    if (error instanceof HuvelaError) return { code: error.code, rule: (error.details as { rule?: string } | undefined)?.rule };
    throw error;
  }
  throw new Error('expected a refusal');
};

describe('settings', () => {
  it('read their defaults until saved, and refuse a stale version', async () => {
    const { t, manager } = await recruitingWorld();
    expect((await recruitingConfiguration(manager.ctx, {})).settings).toEqual({ requisitionApproval: 'required', internalPostingScope: 'legal_entity', planEnforcement: 'off', confidentialByDefault: false, identityHiddenUntil: null, version: 0 });
    await expectAuditEvent(t, { action: 'recruiting.settings.saved' }, () => saveSettings(t.ctx, { requisitionApproval: 'not_required', internalPostingScope: 'organization' }, { expectedVersion: 0 }));
    expect((await recruitingConfiguration(t.ctx, {})).settings).toMatchObject({ requisitionApproval: 'not_required', internalPostingScope: 'organization', version: 1 });
    expect(await failure(saveSettings(t.ctx, { requisitionApproval: 'required' }, { expectedVersion: 0 }))).toMatchObject({ code: 'version_conflict' });
    expect(await failure(saveSettings(manager.ctx, { requisitionApproval: 'required' }))).toMatchObject({ code: 'no_permission' });
  });
});

describe('Pipeline Templates', () => {
  it('save a valid pipeline and refuse one without exactly one application stage and an offer last', async () => {
    const { t } = await recruitingWorld();
    const saved = await savePipelineTemplate(t.ctx, {
      name: 'Especialista',
      stages: [{ kind: 'application', name: 'Inscrição' }, { kind: 'interview', name: 'Entrevista', expectedDays: 5 }, { kind: 'offer', name: 'Proposta' }],
    });
    expect(saved).toMatchObject({ name: 'Especialista', active: true, version: 1, stages: [{ kind: 'application' }, { kind: 'interview', expectedDays: 5 }, { kind: 'offer' }] });
    expect(await failure(savePipelineTemplate(t.ctx, { name: 'Sem proposta', stages: [{ kind: 'application', name: 'Inscrição' }, { kind: 'interview', name: 'Entrevista' }] })))
      .toEqual({ code: 'invalid_input', rule: 'offer_stage_count' });
    const renamed = await savePipelineTemplate(t.ctx, { id: saved.id, name: 'Especialista (técnico)', active: false, stages: saved.stages }, { expectedVersion: saved.version });
    expect(renamed).toMatchObject({ name: 'Especialista (técnico)', active: false, version: 2 });
    expect((await auditEventsOf(t)).map(event => event.action)).toEqual(expect.arrayContaining(['recruiting.pipeline_template.created', 'recruiting.pipeline_template.changed']));
  });
});

describe('close reasons', () => {
  it('ship the starter reasons, add a reason of the Organization and keep its outcome and class fixed', async () => {
    const { t } = await recruitingWorld();
    const reasons = (await recruitingConfiguration(t.ctx, {})).closeReasons;
    expect(reasons.map(reason => reason.code).sort()).toEqual(STARTER_CLOSE_REASONS.map(reason => reason.code).sort());
    expect(reasons.every(reason => reason.name === null)).toBe(true);
    expect(await failure(saveCloseReason(t.ctx, { code: 'mudou_de_cidade', name: 'Mudou de cidade', outcome: 'rejected', reasonClass: 'candidate' })))
      .toEqual({ code: 'invalid_input', rule: 'outcome_class_mismatch' });
    const added = await saveCloseReason(t.ctx, { code: 'mudou_de_cidade', name: 'Mudou de cidade', outcome: 'withdrawn', reasonClass: 'candidate' });
    expect(await failure(saveCloseReason(t.ctx, { code: 'mudou_de_cidade', name: 'Outra', outcome: 'withdrawn', reasonClass: 'candidate' }))).toEqual({ code: 'invalid_input', rule: 'reason_code_taken' });
    expect(await failure(saveCloseReason(t.ctx, { id: added.id, outcome: 'rejected' }, { expectedVersion: added.version }))).toEqual({ code: 'domain_rule_violated', rule: 'reason_fixed_once_created' });
    const retired = await saveCloseReason(t.ctx, { id: added.id, active: false }, { expectedVersion: added.version });
    expect(retired).toMatchObject({ active: false, name: 'Mudou de cidade', version: 2 });
    const starter = reasons.find(reason => reason.code === 'no_reply')!;
    expect(await saveCloseReason(t.ctx, { id: starter.id, name: 'Não respondeu ao contato' }, { expectedVersion: starter.version })).toMatchObject({ name: 'Não respondeu ao contato' });
  });
});

describe('retention periods', () => {
  it('has nothing to confirm while no recruiting activity has a period at the Legal Entity', async () => {
    const { t, le } = await recruitingWorld();
    expect(await failure(confirmRetentionPeriods(t.ctx, { legalEntityId: le }))).toEqual({ code: 'domain_rule_violated', rule: 'nothing_to_confirm' });
  });
});

describe('what the area declares', () => {
  it('declares its processing activities and ships the recruiting lead profile', async () => {
    const activities = privacyDeclarations.filter(entry => entry.module === 'recruiting').map(entry => entry.declaration.activity);
    expect(activities).toEqual(expect.arrayContaining(['recruiting.requisitions', 'recruiting.hiring_teams']));
    const { t } = await recruitingWorld();
    const profiles = await listProfiles((await accessAdministrator(t)).ctx, {});
    expect(profiles.find(profile => profile.key === 'recruiting.lead')).toBeDefined();
  });
});
