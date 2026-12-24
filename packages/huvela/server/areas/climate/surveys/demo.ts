/**
 * Operation group `surveys`'s part of the `climate` area's demo: the group's annual climate survey
 * and the Manaus plant's quarterly pulse, both from the shipped templates, designed and published
 * seven months before the anchor (through `at`), so that the Rounds of the `rounds` part can run in
 * the past. Through the entry point only.
 */
import { type DemoStory, at } from '../../../demo';
import { PERSONA_USER_PREFIX } from '../../../kernel/access';
import { AUDIENCES_USE } from '../../../kernel/audience';
import { type CommandContext, withActor } from '../../../kernel/http';
import { saveBankItem } from './bank';
import { CLIMATE_MANAGE, CLIMATE_VIEW } from './kinds';
import { publishSurvey, saveSurveyDraft } from './surveys';
import { SHIPPED_TEMPLATES, type TemplateKey } from './templates';

/** The titles the demo gives the two Surveys (a customer types them in Portuguese). */
export const DEMO_SURVEYS: Readonly<Record<'annual' | 'pulse', { template: TemplateKey; title: Record<string, string> }>> = {
  annual: { template: 'general_climate', title: { 'pt-br': 'Pesquisa de clima anual', 'en': 'Annual climate survey', 'es': 'Encuesta de clima anual' } },
  pulse: { template: 'pulse', title: { 'pt-br': 'Pulso trimestral da Fábrica Manaus', 'en': 'Manaus plant quarterly pulse', 'es': 'Pulso trimestral de la Fábrica Manaus' } },
};

/**
 * The demo's listening owner: the administrator persona (the People manager), with the Host
 * Permissions the listening owner profile gives, whoever loads the story.
 */
export function listeningOwner(ctx: CommandContext, story: DemoStory): CommandContext {
  const persona = story.persona('administrator');
  const person = story.persons.find(item => item.id === persona.personId);
  const name = person ? `${(person.socialName ?? person.civilName).given} ${(person.socialName ?? person.civilName).family}` : persona.key;
  return withActor(ctx, { kind: 'user', userId: `${PERSONA_USER_PREFIX}${persona.key}`, name }, [CLIMATE_VIEW, CLIMATE_MANAGE, AUDIENCES_USE]);
}

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  await at(listeningOwner(ctx, story), story.date({ months: -7 }), async (past) => {
    const themeName = { 'pt-br': 'Segurança no trabalho', 'en': 'Safety at work', 'es': 'Seguridad en el trabajo' };
    await saveBankItem(past, { theme: 'safety_culture', themeName, type: 'scale', text: { 'pt-br': 'Posso interromper uma tarefa se ela não for segura.', 'en': 'I can stop a task if it is unsafe.', 'es': 'Puedo detener una tarea si no es segura.' } });
    const handover = await saveBankItem(past, { theme: 'communication', type: 'scale', text: { 'pt-br': 'Recebo informações úteis na troca de turno.', 'en': 'I receive useful information at shift handover.', 'es': 'Recibo información útil en el relevo de turno.' } });
    await saveBankItem(past, { ...handover, text: { ...handover.text, en: 'I get the information I need at shift handover.' } }, { expectedVersion: handover.version! });
    await saveBankItem(past, { theme: 'safety_culture', themeName, type: 'scale', active: false, text: { 'pt-br': 'As instruções de segurança são fáceis de encontrar.', 'en': 'Safety instructions are easy to find.', 'es': 'Las instrucciones de seguridad son fáciles de encontrar.' } });
    for (const entry of Object.values(DEMO_SURVEYS)) {
      const template = SHIPPED_TEMPLATES.find(item => item.key === entry.template)!;
      const created = await saveSurveyDraft(past, { template: entry.template });
      const saved = await saveSurveyDraft(past, { surveyId: created.id, content: { ...template.content, title: entry.title } }, { expectedVersion: created.version });
      await publishSurvey(past, { surveyId: saved.id }, { expectedVersion: saved.version });
    }
  });
}

export const demo = { seed };
