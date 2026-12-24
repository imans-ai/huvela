/**
 * Operation group `surveys` of the `climate` area through its entry point: Surveys from the shipped
 * templates, the publishing rules, revisions that keep earlier items hidden, the Question Bank's
 * keys, archiving, typed errors, version conflicts and audit events.
 */
import { describe, expect, it } from 'vitest';
import {
  ENPS_KEY, SHIPPED_ITEMS, SHIPPED_THEMES, archiveSurvey, bankItems, publishSurvey, saveBankItem, saveSurveyDraft, scheduleRound, survey, surveys, templates,
} from '../../../server/areas/climate';
import { climateSurveyRevision } from '../../../server/areas/climate/surveys/schema';
import { expectAuditEvent, expectImmutable } from '../../support';
import { EVERYONE, MANAGE, VIEW, window, world } from './world';

describe('the shipped Question Bank and templates', () => {
  it('ships 48 items, four per Theme in twelve Themes, and the eNPS item, in every locale', async () => {
    const w = await world();
    const items = await bankItems(w.t.ctx, {});
    expect(SHIPPED_THEMES).toHaveLength(12);
    expect(items.filter(item => item.origin === 'shipped' && item.type === 'scale')).toHaveLength(48);
    for (const theme of SHIPPED_THEMES) expect(items.filter(item => item.theme === theme)).toHaveLength(4);
    expect(items.find(item => item.key === ENPS_KEY)).toMatchObject({ type: 'nps' });
    for (const item of SHIPPED_ITEMS) expect(Object.keys(item.text).sort()).toEqual(['en', 'es', 'pt-br']);
  });

  it('ships templates within ten minutes, each with the note that it is not a psychosocial assessment', async () => {
    const w = await world();
    const shipped = await templates(w.t.ctx, {});
    expect(shipped.map(template => template.key)).toEqual(expect.arrayContaining(['general_climate', 'pulse', 'enps', 'onboarding', 'exit']));
    const general = shipped.find(template => template.key === 'general_climate')!;
    expect(general.content.elements.filter(element => element.kind === 'bank')).toHaveLength(37);
    for (const template of shipped) {
      expect(template.minutes).toBeLessThanOrEqual(10);
      expect(template.noteKey).toBe('huvela.climate.surveys.templates.not_psychosocial');
    }
  });

  it('needs huvela.climate.view to read and huvela.climate.manage to design', async () => {
    const w = await world();
    const reader = await w.t.asUser({ id: 'climate-reader' }, { permissions: [VIEW] });
    await expect(templates(reader.ctx, {})).resolves.toEqual(expect.arrayContaining([expect.objectContaining({ key: 'enps' })]));
    await expect(saveSurveyDraft(reader.ctx, { template: 'enps' })).rejects.toMatchObject({ code: 'no_permission' });
    const nobody = await w.t.asUser({ id: 'climate-nobody' }, { permissions: [] });
    await expect(surveys(nobody.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('designing and publishing a Survey', () => {
  it('creates a Survey from a template and publishes it as revision 1 with its minutes', async () => {
    const w = await world();
    const created = await expectAuditEvent(w.t, { action: 'climate.survey.created' }, () => saveSurveyDraft(w.t.ctx, { template: 'enps' }));
    expect(created).toMatchObject({ kind: 'enps', state: 'draft', changed: true, issues: [], minutes: 2 });
    const published = await expectAuditEvent(w.t, { action: 'climate.survey.published' }, () => publishSurvey(w.t.ctx, { surveyId: created.id }, { expectedVersion: created.version }));
    expect(published).toMatchObject({ state: 'published', changed: false, latest: { number: 1, minutes: 2 } });
    await expect(publishSurvey(w.t.ctx, { surveyId: created.id })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'nothing_to_publish' } });
    await expectImmutable(w.t, climateSurveyRevision);
  });

  it('refuses to publish what breaks a rule, naming each problem on its path', async () => {
    const w = await world();
    const created = await saveSurveyDraft(w.t.ctx, { template: 'enps' });
    const content = created.content;
    const saved = await saveSurveyDraft(w.t.ctx, {
      surveyId: created.id,
      content: {
        ...content,
        purpose: { 'pt-br': 'Só em português' },
        elements: [
          ...content.elements,
          { kind: 'bank', key: 'bank.workload.1' },
          { kind: 'own', id: 'shift', type: 'single_choice', text: { 'pt-br': 'Turno', 'en': 'Shift', 'es': 'Turno' }, options: [{ id: 'day', text: { 'pt-br': 'Dia', 'en': 'Day', 'es': 'Día' } }, { id: 'night', text: { 'pt-br': 'Noite', 'en': 'Night', 'es': 'Noche' } }] },
          { kind: 'open', id: 'a', text: { 'pt-br': 'A', 'en': 'A', 'es': 'A' } },
          { kind: 'open', id: 'b', text: { 'pt-br': 'B', 'en': 'B', 'es': 'B' } },
          { kind: 'open', id: 'c', text: { 'pt-br': 'C', 'en': 'C', 'es': 'C' } },
        ],
      },
    }, { expectedVersion: created.version });
    const codes = saved.issues.map(issue => issue.code);
    expect(codes).toEqual(expect.arrayContaining(['text_every_locale', 'own_choice_custom_only', 'too_many_open_questions']));
    await expect(publishSurvey(w.t.ctx, { surveyId: created.id })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'survey_not_publishable' } });
  });

  it('refuses a draft with an unknown bank key or a repeated element, and a stale version', async () => {
    const w = await world();
    const created = await saveSurveyDraft(w.t.ctx, { template: 'enps' });
    await expect(saveSurveyDraft(w.t.ctx, { surveyId: created.id, content: { ...created.content, elements: [{ kind: 'bank', key: 'bank.nothing.9' }] } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'survey_invalid', issues: [expect.objectContaining({ code: 'bank_item_unknown' })] } });
    await expect(saveSurveyDraft(w.t.ctx, { surveyId: created.id, content: { ...created.content, elements: [{ kind: 'bank', key: ENPS_KEY }, { kind: 'bank', key: ENPS_KEY }] } }))
      .rejects.toMatchObject({ details: { issues: [expect.objectContaining({ code: 'element_repeated' })] } });
    await saveSurveyDraft(w.t.ctx, { surveyId: created.id, content: created.content }, { expectedVersion: created.version });
    await expect(saveSurveyDraft(w.t.ctx, { surveyId: created.id, content: created.content }, { expectedVersion: created.version })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(saveSurveyDraft(w.t.ctx, { surveyId: created.id, kind: 'pulse', content: created.content })).rejects.toMatchObject({ details: { rule: 'kind_fixed' } });
  });

  it('publishes a revision that keeps an item it no longer asks, hidden, so the engine never loses it', async () => {
    const w = await world();
    const created = await saveSurveyDraft(w.t.ctx, { template: 'enps' });
    const first = await publishSurvey(w.t.ctx, { surveyId: created.id });
    const elements = first.content.elements.filter(element => element.kind !== 'open');
    const edited = await saveSurveyDraft(w.t.ctx, { surveyId: created.id, content: { ...first.content, elements: [...elements, { kind: 'bank', key: 'bank.growth.1' }] } }, { expectedVersion: first.version });
    expect(edited).toMatchObject({ state: 'published', changed: true, latest: { number: 1 } });
    const second = await publishSurvey(w.t.ctx, { surveyId: created.id }, { expectedVersion: edited.version });
    expect(second.latest?.number).toBe(2);
    const revisions = await w.t.db.select().from(climateSurveyRevision);
    const latest = revisions.find(row => row.surveyId === created.id && row.number === 2)!;
    expect(latest.questionnaire.items.map(item => [item.id, item.hidden === true])).toEqual([['b_enps_1', false], ['b_growth_1', false], ['x_reason', true]]);
  });

  it('archives a Survey only when no Round of it is scheduled or open', async () => {
    const w = await world();
    const round = await scheduleRound(w.t.ctx, { surveyId: w.pulse.id, identityMode: 'anonymous', audience: EVERYONE, dimensions: [], ...window(w) });
    await expect(archiveSurvey(w.t.ctx, { surveyId: w.pulse.id })).rejects.toMatchObject({ details: { rule: 'survey_has_active_round' } });
    expect(round.state).toBe('scheduled');
    const archived = await expectAuditEvent(w.t, { action: 'climate.survey.archived' }, () => archiveSurvey(w.t.ctx, { surveyId: w.annual.id }));
    expect(archived.state).toBe('archived');
    await expect(saveSurveyDraft(w.t.ctx, { surveyId: w.annual.id, content: archived.content })).rejects.toMatchObject({ details: { rule: 'survey_archived' } });
    expect((await survey(w.t.ctx, { surveyId: w.annual.id })).state).toBe('archived');
  });
});

describe('the Question Bank of the Organization', () => {
  it('lets a manager without survey-view permission read the bank but denies an unrelated actor', async () => {
    const w = await world();
    const manager = await w.t.asUser({ id: 'bank-manager' }, { permissions: [MANAGE] });
    const outsider = await w.t.asUser({ id: 'bank-outsider' }, { permissions: [] });
    expect(await bankItems(manager.ctx, {})).toEqual(expect.arrayContaining([expect.objectContaining({ key: ENPS_KEY })]));
    await expect(bankItems(outsider.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  });
  it('adds an item under the next key of its Theme, and a text correction keeps the key', async () => {
    const w = await world();
    const added = await expectAuditEvent(w.t, { action: 'climate.bank_item.added' }, () => saveBankItem(w.t.ctx, {
      theme: 'workload',
      type: 'scale',
      text: { 'pt-br': 'Consigo me desconectar depois do expediente.', 'en': 'I can switch off after work.', 'es': 'Puedo desconectarme después del trabajo.' },
    }));
    expect(added).toMatchObject({ key: 'bank.workload.5', origin: 'organization', revision: 1 });
    const corrected = await expectAuditEvent(w.t, { action: 'climate.bank_item.corrected' }, () => saveBankItem(w.t.ctx, {
      key: added.key,
      theme: 'workload',
      type: 'scale',
      text: { ...added.text, en: 'I can switch off after my working day.' },
    }, { expectedVersion: added.version! }));
    expect(corrected).toMatchObject({ key: 'bank.workload.5', revision: 2 });
    await expect(saveBankItem(w.t.ctx, { key: added.key, theme: 'workload', type: 'nps', text: added.text })).rejects.toMatchObject({ details: { rule: 'meaning_change_new_key' } });
    await expect(saveBankItem(w.t.ctx, { key: 'bank.workload.1', theme: 'workload', type: 'scale', text: added.text })).rejects.toMatchObject({ details: { rule: 'shipped_item' } });
  });

  it('names a Theme of the Organization\'s own, and refuses choices without two options', async () => {
    const w = await world();
    await expect(saveBankItem(w.t.ctx, { theme: 'safety_culture', type: 'scale', text: { en: 'Safety comes first here.' } })).rejects.toMatchObject({ details: { rule: 'theme_name_required' } });
    const own = await saveBankItem(w.t.ctx, { theme: 'safety_culture', themeName: { en: 'Safety culture' }, type: 'scale', text: { en: 'Safety comes first here.' } });
    expect(own).toMatchObject({ key: 'bank.safety_culture.1', themeName: { en: 'Safety culture' } });
    await expect(saveBankItem(w.t.ctx, { theme: 'workload', type: 'single_choice', text: { en: 'Which?' }, options: [{ id: 'a', text: { en: 'A' } }] }))
      .rejects.toMatchObject({ details: { rule: 'two_options' } });
  });
});
