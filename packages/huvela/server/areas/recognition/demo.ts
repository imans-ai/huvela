/**
 * The `recognition` area's facts in the shared demo story: thirty Recognitions over the last three
 * months between the people of the group, across the four Company Values the `org` seed adds,
 * written through the area's own write paths at the day each happened (`at`), with ids derived from
 * story keys (`recognition:…`). Read by `server/demo/seeds.ts`; never in the production bundle.
 *
 * - Preferences vary: the payroll approver asks first (one Recognition waits for her answer, the
 *   earlier ones she allowed), the payroll analyst keeps to herself what she has received since
 *   three weeks ago, the plant operator hides the number of his work anniversary.
 * - One is private by the author's choice, one goes to three colleagues, one is hidden by its
 *   recipient, one was reported and hidden by a moderator (with its reason), one waits for a plant
 *   operator who has no Host User (`awaiting_recipient`), and one carries an open report for the
 *   moderation queue.
 * - The person under a Visibility Restriction appears nowhere.
 *
 * Only the personas of the cast have a Host User, so the wall shows what they gave one another;
 * Celebrations appear for them when an anniversary falls in the week (no birthday is published in
 * the Directory yet).
 */
import { type DemoSeed, type PersonaCode, at } from '../../demo';
import type { CommandContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import type { RequestedAudience } from './domain/model';
import { writeModeration, writeReport } from './moderation';
import { writePreference } from './preferences';
import { standingOf, writeAnswer, writeHide, writeRecognition } from './recognitions';
import { writeSettings } from './settings';
import { type RecognitionRow, findRecognition } from './standing';

type Who = PersonaCode | 'plant_operator';

interface DemoRecognition {
  readonly key: string;
  readonly days: number;
  readonly from: PersonaCode;
  readonly to: readonly Who[];
  readonly value: 'seguranca' | 'juntos' | 'resultado' | 'aprender';
  readonly message: string;
  readonly audience?: RequestedAudience;
}

const RECOGNITIONS: readonly DemoRecognition[] = [
  { key: 'fechamento-agosto', days: -88, from: 'payroll_approver', to: ['payroll_analyst'], value: 'resultado', message: 'Obrigada por fechar a folha de agosto dois dias antes do prazo, com tudo conferido.' },
  { key: 'treinamento-epi', days: -86, from: 'manager', to: ['employee'], value: 'seguranca', message: 'Josué, você explicou o uso do protetor auricular para os novatos com muita paciência. Valeu!' },
  { key: 'onboarding-planta', days: -84, from: 'hr_generalist', to: ['manager'], value: 'juntos', message: 'Adriana, a integração dos novos operadores ficou muito mais organizada com o seu roteiro.' },
  { key: 'politica-remoto', days: -81, from: 'administrator', to: ['hr_generalist'], value: 'resultado', message: 'Bruno, a revisão da política de trabalho remoto ficou clara e chegou no prazo combinado.' },
  { key: 'curso-esocial', days: -79, from: 'payroll_analyst', to: ['payroll_approver'], value: 'aprender', message: 'Renata, obrigada por compartilhar o material do curso de eSocial com toda a equipe.' },
  { key: 'parada-linha', days: -76, from: 'employee', to: ['manager'], value: 'seguranca', message: 'Obrigado por parar a linha 2 na hora certa quando o sensor falhou. Ninguém se machucou.' },
  { key: 'ferias-coletivas', days: -73, from: 'hr_generalist', to: ['payroll_analyst'], value: 'juntos', message: 'Larissa, o cálculo das férias coletivas saiu certinho graças à sua conferência dupla.' },
  { key: 'auditoria', days: -70, from: 'payroll_approver', to: ['administrator'], value: 'resultado', message: 'Cláudia, a preparação para a auditoria foi impecável. Respondemos tudo no primeiro dia.' },
  { key: 'mentoria', days: -66, from: 'manager', to: ['hr_generalist'], value: 'aprender', message: 'Bruno, as conversas de mentoria com os líderes de turno estão fazendo diferença na planta.' },
  { key: 'quase-acidente', days: -63, from: 'administrator', to: ['employee'], value: 'seguranca', message: 'Josué, obrigado por registrar o quase acidente da empilhadeira. É assim que evitamos o próximo.' },
  { key: 'beneficios', days: -60, from: 'payroll_analyst', to: ['hr_generalist'], value: 'juntos', message: 'Bruno, a campanha de adesão ao plano odontológico chegou a todas as unidades. Ótimo trabalho!' },
  { key: 'convencao', days: -57, from: 'administrator', to: ['payroll_approver'], value: 'resultado', message: 'Renata, aplicar o reajuste da convenção em todas as folhas sem nenhum erro foi um feito.' },
  { key: 'feedback-privado', days: -55, from: 'administrator', to: ['hr_generalist'], value: 'juntos', message: 'Bruno, obrigada por me apoiar na conversa difícil da semana passada. Fez toda a diferença.', audience: 'private' },
  { key: 'escala-turnos', days: -52, from: 'employee', to: ['hr_generalist'], value: 'juntos', message: 'Bruno, obrigado por ajudar a resolver a troca de turno da minha equipe tão rápido.' },
  { key: 'relatorio-custos', days: -50, from: 'hr_generalist', to: ['administrator'], value: 'resultado', message: 'Cláudia, o relatório de custos de pessoal ficou muito mais fácil de ler na nova versão.' },
  { key: 'ajuda-sistema', days: -47, from: 'payroll_approver', to: ['payroll_analyst'], value: 'aprender', message: 'Larissa, obrigada por ensinar a nova rotina de importação para quem chegou agora.' },
  { key: 'pausa-termica', days: -45, from: 'manager', to: ['employee'], value: 'seguranca', message: 'Josué, você lembrou todo mundo das pausas de hidratação nos dias mais quentes. Muito obrigada.' },
  { key: 'admissoes', days: -42, from: 'hr_generalist', to: ['payroll_approver'], value: 'juntos', message: 'Renata, as admissões do mês entraram na folha sem nenhuma pendência. Obrigado pela parceria.' },
  { key: 'semana-sipat', days: -38, from: 'administrator', to: ['hr_generalist', 'manager', 'employee'], value: 'seguranca', message: 'A semana de prevenção na planta foi um sucesso graças a vocês três. Obrigada pela dedicação.' },
  { key: 'indicadores', days: -35, from: 'payroll_analyst', to: ['administrator'], value: 'aprender', message: 'Cláudia, obrigada por explicar os indicadores de rotatividade para a equipe de folha.' },
  { key: 'comentario-atestado', days: -31, from: 'payroll_analyst', to: ['employee'], value: 'juntos', message: 'Josué, obrigada por mandar o atestado da cirurgia logo, assim a folha saiu certa para você.' },
  { key: 'linha-nova', days: -28, from: 'manager', to: ['administrator'], value: 'resultado', message: 'Cláudia, o apoio para contratar a equipe da linha nova foi decisivo para cumprirmos o prazo.' },
  { key: 'reuniao-geral', days: -24, from: 'employee', to: ['administrator'], value: 'juntos', message: 'Cláudia, a reunião geral na planta respondeu às dúvidas de todo mundo. Obrigado por vir.' },
  { key: 'prazo-dctf', days: -21, from: 'payroll_approver', to: ['hr_generalist'], value: 'resultado', message: 'Bruno, você cobriu as entregas da folha na minha ausência e nada atrasou. Muito obrigada!' },
  { key: 'checklist', days: -17, from: 'hr_generalist', to: ['employee'], value: 'seguranca', message: 'Josué, o checklist de partida da máquina que você sugeriu já está em todos os turnos.' },
  { key: 'novata', days: -13, from: 'manager', to: ['plant_operator'], value: 'aprender', message: 'Kelly, você aprendeu a operar a envasadora em tempo recorde. Parabéns pela dedicação!' },
  { key: 'ponto-eletronico', days: -10, from: 'payroll_analyst', to: ['manager'], value: 'juntos', message: 'Adriana, obrigada por organizar a troca dos relógios de ponto sem parar a produção.' },
  { key: 'plano-carreira', days: -7, from: 'administrator', to: ['payroll_analyst'], value: 'aprender', message: 'Larissa, sua apresentação sobre a trilha de carreira da folha inspirou a equipe toda.' },
  { key: 'virada-turno', days: -4, from: 'employee', to: ['manager'], value: 'resultado', message: 'Adriana, a nova passagem de turno reduziu as paradas da linha. Obrigado por ouvir a equipe.' },
  { key: 'fechamento-novembro', days: -2, from: 'manager', to: ['payroll_approver'], value: 'juntos', message: 'Renata, obrigada pela ajuda com as horas extras de novembro da planta. Tudo resolvido!' },
];

/** The day the payroll analyst chose to keep what she receives to herself. */
const ANALYST_CHOOSES = -20;

export const demo: DemoSeed = {
  dependsOn: ['structure', 'catalog', 'access', 'org', 'people'],
  async seed(ctx, story) {
    const persona = (code: PersonaCode): Id => story.persona(code).personId;
    const person = (who: Who): Id => (who === 'plant_operator' ? story.relationship('relationship:operator-2').personId : persona(who));

    await at(ctx, story.date({ days: -90 }), async (past) => {
      await writeSettings(past, { wallOn: true, defaultPreference: 'publicly', allowance: 12, celebrationScope: 'establishment' });
      await writePreference(past, persona('payroll_approver'), { show: 'ask_me_first' });
      await writePreference(past, persona('employee'), { anniversary: 'hidden_number' });
    });

    const written = new Map<string, Id>();
    let analystChose = false;
    for (const item of RECOGNITIONS) {
      if (!analystChose && item.days > ANALYST_CHOOSES) {
        await at(ctx, story.date({ days: ANALYST_CHOOSES }), past => writePreference(past, persona('payroll_analyst'), { show: 'only_to_me' }));
        analystChose = true;
      }
      const row = await at(ctx, story.date({ days: item.days }), past => writeRecognition(past, persona(item.from), {
        newId: story.id(`recognition:${item.key}`),
        recipientIds: item.to.map(person),
        valueCode: item.value,
        message: item.message,
        audience: item.audience ?? 'public',
      }));
      written.set(item.key, row.id);
    }
    const rowOf = async (past: CommandContext, key: string): Promise<RecognitionRow> => (await findRecognition(past, written.get(key)!))!;
    const allow = (key: string, days: number) => at(ctx, story.date({ days }), async past => writeAnswer(past, await standingOf(past, await rowOf(past, key)), persona('payroll_approver'), true));

    // The payroll approver allowed the earlier ones; the last waits for her answer.
    await allow('curso-esocial', -78);
    await allow('convencao', -56);
    await allow('admissoes', -41);
    // The administrator removed a thank-you she preferred not to show.
    await at(ctx, story.date({ days: -49 }), async past => writeHide(past, await standingOf(past, await rowOf(past, 'relatorio-custos')), persona('administrator')));
    // A message that exposed a colleague's health was reported and hidden by a moderator.
    await at(ctx, story.date({ days: -30 }), async past => writeReport(past, await rowOf(past, 'comentario-atestado'), persona('manager'), { reason: 'private_information', note: 'A mensagem cita a cirurgia de um colega.' }));
    await at(ctx, story.date({ days: -29 }), async past => writeModeration(past, await rowOf(past, 'comentario-atestado'), { decision: 'hide', reason: 'Expõe informação de saúde de um colega.' }));
    // A report waiting for the moderators.
    await at(ctx, story.date({ days: -1 }), async past => writeReport(past, await rowOf(past, 'virada-turno'), persona('hr_generalist'), { reason: 'other', note: 'Verificar se a mensagem cita a parada da linha 3, que ainda está em apuração.' }));
  },
};
