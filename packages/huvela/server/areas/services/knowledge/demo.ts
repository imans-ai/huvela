import type { DemoStory } from '../../../demo';
import { type CommandContext, withActor } from '../../../kernel/http';
import { publishArticle, saveArticleDraft, setArticleSettings, submitArticleForReview } from './commands';

const topics = [
  ['vacation', 'Como planejar férias', 'Planning leave', 'Cómo planificar vacaciones'],
  ['payslip', 'Como ler o recibo de pagamento', 'Reading your payslip', 'Cómo leer la nómina'],
  ['medical-certificate', 'Como enviar um atestado', 'Sending a medical certificate', 'Cómo enviar un justificante médico'],
  ['year-end-pay', 'Entenda o décimo terceiro', 'Understanding year-end pay', 'Cómo entender la paga de fin de año'],
  ['meal-voucher', 'Auxílio alimentação', 'Meal allowance', 'Ayuda de alimentación'],
  ['time-bank', 'Acompanhe seu banco de horas', 'Checking your time balance', 'Cómo consultar tu saldo de horas'],
  ['lisbon-leave', 'Férias em Lisboa', 'Leave in Lisbon', 'Vacaciones en Lisboa'],
  ['expenses', 'Despesas de trabalho', 'Work expenses', 'Gastos de trabajo'],
  ['manager-help', 'Como orientar sua equipe', 'Helping your team find support', 'Cómo orientar a tu equipo'],
  ['desk-intake', 'Primeiro atendimento na central', 'Taking a request at the Desk', 'Primera atención en la central'],
  ['before-start', 'Antes do primeiro dia', 'Before your first day', 'Antes del primer día'],
  ['equipment', 'Cuidados com equipamentos', 'Looking after equipment', 'Cuidado de los equipos'],
  ['old-guide', 'Guia anterior de atendimento', 'Previous service guide', 'Guía anterior de atención'],
  ['employment-letter', 'Declaração de vínculo', 'Employment letter', 'Certificado de empleo'],
  ['track-request', 'Acompanhe seu pedido', 'Tracking your request', 'Cómo seguir tu solicitud'],
] as const;

const editions = [
  ['pt-br', 1, 'Confira os passos para encontrar o atendimento certo.', '## Onde começar\n\nConsulte os serviços disponíveis. Se precisar de ajuda, procure a central de RH.'],
  ['en', 2, 'Find out where to start.', '## Where to start\n\nCheck the available services. If you need help, contact the HR desk.'],
  ['es', 3, 'Consulta por dónde empezar.', '## Por dónde empezar\n\nConsulta los servicios disponibles. Si necesitas ayuda, contacta con la central de RR. HH.'],
] as const;

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const author = withActor(ctx, { kind: 'user', userId: 'demo-persona:administrator', name: 'Helena' }, ['huvela.knowledge.write']);
    const hr = withActor(ctx, { kind: 'user', userId: 'demo-persona:hr_generalist', name: 'Bruno' }, ['huvela.services.handle']);
    const payroll = withActor(ctx, { kind: 'user', userId: 'demo-persona:payroll_analyst', name: 'Larissa' }, ['huvela.services.handle']);
    for (const topic of topics) {
      const [key] = topic;
      const desk = ['payslip', 'year-end-pay'].includes(key) ? 'payroll' : 'hr';
      for (const [locale, name, summary, body] of editions) {
        const ref = { key, locale };
        await saveArticleDraft(author, { ...ref, desk, title: topic[name], summary, body });
        if (locale === 'pt-br') {
          await setArticleSettings(author, {
            key, featured: key === 'vacation',
            ...(key === 'manager-help' ? { readers: 'managers' } : key === 'desk-intake' ? { readers: 'desk' } : {}),
            ...(key === 'before-start' ? { stages: ['worker', 'pre_hire'] } : key === 'employment-letter' ? { stages: ['worker', 'former'] } : {}),
            ...(key === 'equipment' ? { policyIds: [story.id('documents:policy:systems')] } : {}),
            ...(key === 'payslip' ? { serviceKeys: ['services.pay_question'] } : key === 'track-request' ? { serviceKeys: ['services.talk_to_hr'] } : {}),
            ...(['lisbon-leave', 'expenses'].includes(key) ? { audience: { groups: [[{ kind: 'legal_entity', values: [story.id('legal-entity:taruvel-europa')] }]] } } : {}),
          });
        }
        await submitArticleForReview(author, ref);
        const past = key === 'old-guide' || (locale === 'pt-br' && ['meal-voucher', 'time-bank'].includes(key));
        await publishArticle(desk === 'hr' ? hr : payroll, {
          ...ref, reviewBy: story.date({ days: past ? -14 : 90 }), validUntil: key === 'old-guide' ? story.date({ days: -1 }) : null,
        });
      }
    }
  },
};
