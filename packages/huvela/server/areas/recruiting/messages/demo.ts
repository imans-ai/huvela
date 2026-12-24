/**
 * Operation group `messages`'s part of the `recruiting` area's demo (item 1): Grupo Taruvel's
 * Message Templates, as HR would write them, the rejection in the three languages its recruiters
 * write in and in European Portuguese for Lisbon. The Messages themselves are written by the
 * candidacies part, on its Candidacies.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { MessageKind, MessageLocale } from './domain/render';
import { messageTemplates, writeMessageTemplate } from './templates';

/** The ids the candidacies part prepares its Messages from. */
export const DEMO_MESSAGE_TEMPLATES = {
  receipt: 'recruiting:message-template-receipt',
  nextStep: 'recruiting:message-template-next-step',
  rejection: 'recruiting:message-template-rejection',
  rejectionEn: 'recruiting:message-template-rejection-en',
  rejectionEs: 'recruiting:message-template-rejection-es',
  rejectionPt: 'recruiting:message-template-rejection-pt',
} as const;

interface DemoTemplate {
  readonly key: string;
  readonly kind: MessageKind;
  readonly name: string;
  readonly locale: MessageLocale;
  readonly subject: string;
  readonly body: string;
}

const TEMPLATES: readonly DemoTemplate[] = [
  {
    key: DEMO_MESSAGE_TEMPLATES.receipt,
    kind: 'receipt',
    name: 'Confirmação de inscrição',
    locale: 'pt-br',
    subject: 'Recebemos sua candidatura para {{opening_title}}',
    body: 'Olá, {{person_name}}.\n\nRecebemos sua candidatura para a vaga de {{opening_title}} na {{legal_entity}}. Vamos analisar seu perfil e retornaremos com os próximos passos.\n\nAtenciosamente,\n{{recruiter_name}}',
  },
  {
    key: DEMO_MESSAGE_TEMPLATES.nextStep,
    kind: 'next_step',
    name: 'Próxima etapa',
    locale: 'pt-br',
    subject: 'Próxima etapa: {{opening_title}}',
    body: 'Olá, {{person_name}}.\n\nSeu perfil avançou no processo para {{opening_title}}. Em breve entraremos em contato para combinar a próxima etapa.\n\n{{recruiter_name}}',
  },
  {
    key: DEMO_MESSAGE_TEMPLATES.rejection,
    kind: 'rejection',
    name: 'Retorno após o processo',
    locale: 'pt-br',
    subject: 'Retorno sobre sua candidatura para {{opening_title}}',
    body: 'Olá, {{person_name}}.\n\nAgradecemos seu interesse na {{legal_entity}}. Desta vez seguiremos com outros perfis para {{opening_title}}. Seus dados continuam protegidos e você pode se candidatar a outras vagas.\n\n{{recruiter_name}}',
  },
  {
    key: DEMO_MESSAGE_TEMPLATES.rejectionEn,
    kind: 'rejection',
    name: 'Feedback after the process',
    locale: 'en',
    subject: 'About your application for {{opening_title}}',
    body: 'Hello {{person_name}},\n\nThank you for your interest in {{legal_entity}}. This time we are moving forward with other candidates for {{opening_title}}.\n\n{{recruiter_name}}',
  },
  {
    key: DEMO_MESSAGE_TEMPLATES.rejectionEs,
    kind: 'rejection',
    name: 'Respuesta tras el proceso',
    locale: 'es',
    subject: 'Sobre tu candidatura para {{opening_title}}',
    body: 'Hola, {{person_name}}:\n\nGracias por tu interés en {{legal_entity}}. En esta ocasión seguiremos con otras candidaturas para {{opening_title}}.\n\n{{recruiter_name}}',
  },
  {
    key: DEMO_MESSAGE_TEMPLATES.rejectionPt,
    kind: 'rejection',
    name: 'Resposta após o processo (Portugal)',
    locale: 'pt-pt',
    subject: 'Sobre a sua candidatura a {{opening_title}}',
    body: 'Olá, {{person_name}}.\n\nAgradecemos o seu interesse na {{legal_entity}}. Desta vez, vamos avançar com outras candidaturas para {{opening_title}}.\n\n{{recruiter_name}}',
  },
];

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const existing = new Set((await messageTemplates(ctx, {})).map(template => template.id));
    for (const template of TEMPLATES) {
      const id = story.id(template.key);
      if (existing.has(id)) continue;
      await writeMessageTemplate(ctx, { kind: template.kind, name: template.name, locale: template.locale, subject: template.subject, body: template.body }, { id });
    }
  },
};
