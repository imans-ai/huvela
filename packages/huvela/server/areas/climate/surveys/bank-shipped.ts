/**
 * The Question Bank Huvela ships: 48 original items, four in each of twelve Themes, plus the eNPS
 * item, in `pt-br`, `en` and `es`. Every item is answered on the 1–5 agreement scale (the eNPS item
 * on 0–10) and may be skipped.
 *
 * Provenance and licence: the wording of the items in this file was written for Huvela and is
 * dedicated to the public domain under CC0 1.0
 * (https://creativecommons.org/publicdomain/zero/1.0/); the code around it stays AGPL-3.0-only. It
 * was written so that no item copies or closely paraphrases the Gallup Q12 or the UWES; the review
 * against them is a pending specialist item, as is the review of the translations (not validated in
 * Brazil).
 *
 * A key never changes meaning: a text correction keeps it, a change of meaning, scale, options or
 * reference period is a new key. An optional `pay_benefits` Theme is not shipped.
 */
import type { LocalizedText } from './kinds';

export const SHIPPED_THEMES = [
  'role_clarity',
  'enablement',
  'workload',
  'manager',
  'teamwork',
  'communication',
  'voice_respect',
  'recognition',
  'growth',
  'fairness_inclusion',
  'leadership_direction',
  'purpose_pride',
] as const;
export type ShippedTheme = (typeof SHIPPED_THEMES)[number];

/** The Theme of the eNPS item: it has no Theme score. */
export const ENPS_THEME = 'enps';
export const ENPS_KEY = 'bank.enps.1';

export const MOOD_KEY = 'bank.mood.1';

export interface ShippedItem {
  readonly key: string;
  readonly theme: string;
  readonly type: 'scale' | 'nps' | 'single_choice';
  readonly options?: readonly { readonly id: string; readonly text: LocalizedText }[];
  /** `negative`: agreeing is unfavourable; the bands flip, the scale shown never does. */
  readonly polarity: 'positive' | 'negative';
  readonly text: LocalizedText;
}

const t = (en: string, ptBr: string, es: string): LocalizedText => ({ 'pt-br': ptBr, en, es });

const ITEMS: Readonly<Record<ShippedTheme, readonly LocalizedText[]>> = {
  role_clarity: [
    t('My responsibilities in my role are clearly defined.', 'Minhas responsabilidades na minha função estão bem definidas.', 'Mis responsabilidades en mi puesto están bien definidas.'),
    t('When priorities change, someone explains what changes for my work.', 'Quando as prioridades mudam, alguém explica o que muda no meu trabalho.', 'Cuando cambian las prioridades, alguien explica qué cambia en mi trabajo.'),
    t('I understand how my work contributes to my team\'s results.', 'Entendo como o meu trabalho contribui para os resultados da minha equipe.', 'Entiendo cómo mi trabajo contribuye a los resultados de mi equipo.'),
    t('I know whom to turn to when a decision about my work is unclear.', 'Sei a quem recorrer quando uma decisão sobre o meu trabalho não está clara.', 'Sé a quién acudir cuando una decisión sobre mi trabajo no está clara.'),
  ],
  enablement: [
    t('The tools and systems I use let me work without unnecessary delays.', 'As ferramentas e os sistemas que uso me deixam trabalhar sem atrasos desnecessários.', 'Las herramientas y los sistemas que uso me permiten trabajar sin demoras innecesarias.'),
    t('Our work processes make sense to the people who follow them.', 'Nossos processos de trabalho fazem sentido para quem os segue.', 'Nuestros procesos de trabajo tienen sentido para quienes los siguen.'),
    t('I can decide how to carry out my tasks within agreed limits.', 'Posso decidir como realizar minhas tarefas dentro de limites combinados.', 'Puedo decidir cómo realizar mis tareas dentro de límites acordados.'),
    t('When something blocks my work, it is resolved within a reasonable time.', 'Quando algo trava o meu trabalho, isso é resolvido em um prazo razoável.', 'Cuando algo bloquea mi trabajo, se resuelve en un plazo razonable.'),
  ],
  workload: [
    t('The amount of work I am given can be done in my normal working hours.', 'O volume de trabalho que recebo cabe na minha jornada normal.', 'El volumen de trabajo que recibo cabe en mi jornada normal.'),
    t('I can take my breaks and days off without falling behind.', 'Consigo fazer minhas pausas e folgas sem ficar com trabalho atrasado.', 'Puedo tomar mis pausas y días libres sin atrasarme en el trabajo.'),
    t('I often have to stay beyond my hours to finish my work.', 'Com frequência preciso ficar além do meu horário para terminar o trabalho.', 'A menudo tengo que quedarme más allá de mi horario para terminar el trabajo.'),
    t('Peak periods are planned so that they do not last for months.', 'Os períodos de pico são planejados para não durarem meses.', 'Los periodos de mayor carga se planifican para que no duren meses.'),
  ],
  manager: [
    t('My manager gives me useful feedback on my work.', 'Minha liderança me dá retornos úteis sobre o meu trabalho.', 'Mi responsable me da comentarios útiles sobre mi trabajo.'),
    t('My manager is available when I need help.', 'Minha liderança está disponível quando preciso de ajuda.', 'Mi responsable está disponible cuando necesito ayuda.'),
    t('My manager keeps the commitments made to the team.', 'Minha liderança cumpre os compromissos assumidos com a equipe.', 'Mi responsable cumple los compromisos asumidos con el equipo.'),
    t('My manager explains the reasons behind decisions that affect me.', 'Minha liderança explica os motivos das decisões que me afetam.', 'Mi responsable explica los motivos de las decisiones que me afectan.'),
  ],
  teamwork: [
    t('People on my team help each other when someone is overloaded.', 'As pessoas da minha equipe se ajudam quando alguém está sobrecarregado.', 'Las personas de mi equipo se ayudan cuando alguien está sobrecargado.'),
    t('My team shares the information others need to do their work.', 'Minha equipe compartilha as informações de que os outros precisam para trabalhar.', 'Mi equipo comparte la información que los demás necesitan para trabajar.'),
    t('Disagreements in my team are discussed openly and respectfully.', 'Discordâncias na minha equipe são discutidas de forma aberta e respeitosa.', 'Los desacuerdos en mi equipo se discuten de forma abierta y respetuosa.'),
    t('Other teams cooperate with mine when we depend on each other.', 'Outras equipes colaboram com a minha quando dependemos umas das outras.', 'Otros equipos colaboran con el mío cuando dependemos unos de otros.'),
  ],
  communication: [
    t('I receive the information I need about changes in the company in good time.', 'Recebo a tempo as informações de que preciso sobre mudanças na empresa.', 'Recibo a tiempo la información que necesito sobre los cambios en la empresa.'),
    t('Company communications are clear and easy to understand.', 'Os comunicados da empresa são claros e fáceis de entender.', 'Los comunicados de la empresa son claros y fáciles de entender.'),
    t('I hear about important decisions from the company before I hear rumours.', 'Fico sabendo das decisões importantes pela empresa antes de ouvir boatos.', 'Me entero de las decisiones importantes por la empresa antes de oír rumores.'),
    t('I know where to find information about policies and procedures.', 'Sei onde encontrar informações sobre políticas e procedimentos.', 'Sé dónde encontrar información sobre políticas y procedimientos.'),
  ],
  voice_respect: [
    t('I can raise a concern at work without fear of retaliation.', 'Posso levantar uma preocupação no trabalho sem medo de retaliação.', 'Puedo plantear una preocupación en el trabajo sin miedo a represalias.'),
    t('People here treat each other with respect, whatever their position.', 'Aqui as pessoas se tratam com respeito, qualquer que seja o cargo.', 'Aquí las personas se tratan con respeto, sea cual sea su cargo.'),
    t('Suggestions from people like me are taken into account.', 'Sugestões de pessoas como eu são levadas em conta.', 'Las sugerencias de personas como yo se tienen en cuenta.'),
    t('When someone behaves disrespectfully, it is dealt with.', 'Quando alguém age com desrespeito, isso é tratado.', 'Cuando alguien actúa con falta de respeto, se toman medidas.'),
  ],
  recognition: [
    t('Good work is noticed in my team.', 'Um bom trabalho é percebido na minha equipe.', 'Un buen trabajo se nota en mi equipo.'),
    t('I am thanked for my contributions in a way that feels sincere.', 'Recebo agradecimentos sinceros pelas minhas contribuições.', 'Recibo agradecimientos sinceros por mis contribuciones.'),
    t('Effort behind the scenes is acknowledged, not only visible results.', 'O esforço dos bastidores é reconhecido, não só os resultados visíveis.', 'Se reconoce el esfuerzo detrás de escena, no solo los resultados visibles.'),
    t('Recognition here goes to the people who deserve it, not only to the most visible.', 'Aqui o reconhecimento vai para quem merece, não só para quem aparece mais.', 'Aquí el reconocimiento va a quien lo merece, no solo a quien más se ve.'),
  ],
  growth: [
    t('I can develop new skills in my current role.', 'Consigo desenvolver novas habilidades na minha função atual.', 'Puedo desarrollar nuevas habilidades en mi puesto actual.'),
    t('I know what I would need to do to move to another role here.', 'Sei o que precisaria fazer para ir para outra função aqui.', 'Sé lo que tendría que hacer para pasar a otro puesto aquí.'),
    t('The training I receive is useful for my work.', 'Os treinamentos que recebo são úteis para o meu trabalho.', 'Las formaciones que recibo son útiles para mi trabajo.'),
    t('I see a future for myself in this company.', 'Vejo um futuro para mim nesta empresa.', 'Veo un futuro para mí en esta empresa.'),
  ],
  fairness_inclusion: [
    t('Decisions about people here follow clear criteria.', 'Aqui as decisões sobre pessoas seguem critérios claros.', 'Aquí las decisiones sobre personas siguen criterios claros.'),
    t('People of different backgrounds have the same chances here.', 'Pessoas de origens diferentes têm as mesmas chances aqui.', 'Las personas de distintos orígenes tienen las mismas oportunidades aquí.'),
    t('I can be myself at work.', 'Posso ser quem eu sou no trabalho.', 'Puedo ser yo mismo en el trabajo.'),
    t('Rules apply equally to everyone, whatever their position.', 'As regras valem igualmente para todos, qualquer que seja o cargo.', 'Las normas se aplican por igual a todos, sea cual sea su cargo.'),
  ],
  leadership_direction: [
    t('I understand where the company is heading in the coming years.', 'Entendo para onde a empresa está indo nos próximos anos.', 'Entiendo hacia dónde va la empresa en los próximos años.'),
    t('Senior leaders act in line with what they say.', 'A alta liderança age de acordo com o que diz.', 'La alta dirección actúa de acuerdo con lo que dice.'),
    t('I trust the decisions of the company\'s leadership.', 'Confio nas decisões da liderança da empresa.', 'Confío en las decisiones de la dirección de la empresa.'),
    t('Leadership explains the reasons for major changes.', 'A liderança explica os motivos das grandes mudanças.', 'La dirección explica los motivos de los grandes cambios.'),
  ],
  purpose_pride: [
    t('I am proud to tell others where I work.', 'Tenho orgulho de contar onde trabalho.', 'Me enorgullece contar dónde trabajo.'),
    t('The work we do here is useful to our customers and the community.', 'O trabalho que fazemos aqui é útil para os clientes e a comunidade.', 'El trabajo que hacemos aquí es útil para los clientes y la comunidad.'),
    t('I would like to still be working here in two years.', 'Gostaria de ainda estar trabalhando aqui daqui a dois anos.', 'Me gustaría seguir trabajando aquí dentro de dos años.'),
    t('The quality of what we deliver matters to the people here.', 'A qualidade do que entregamos importa para as pessoas daqui.', 'La calidad de lo que entregamos importa a las personas de aquí.'),
  ],
};

/** The negatively worded items: agreeing is unfavourable. */
const NEGATIVE = new Set(['bank.workload.3']);

export const SHIPPED_ITEMS: readonly ShippedItem[] = [
  ...SHIPPED_THEMES.flatMap(theme => ITEMS[theme].map((text, index): ShippedItem => {
    const key = `bank.${theme}.${index + 1}`;
    return { key, theme, type: 'scale', polarity: NEGATIVE.has(key) ? 'negative' : 'positive', text };
  })),
  {
    key: MOOD_KEY, theme: 'mood', type: 'single_choice', polarity: 'positive',
    text: t('How are you feeling at work today?', 'Como você está se sentindo no trabalho hoje?', '¿Cómo se siente hoy en el trabajo?'),
    options: [
      { id: 'very_low', text: t('😞 Very low', '😞 Muito mal', '😞 Muy mal') },
      { id: 'low', text: t('🙁 Low', '🙁 Mal', '🙁 Mal') },
      { id: 'okay', text: t('😐 Okay', '😐 Regular', '😐 Regular') },
      { id: 'good', text: t('🙂 Good', '🙂 Bem', '🙂 Bien') },
      { id: 'very_good', text: t('😄 Very good', '😄 Muito bem', '😄 Muy bien') },
    ],
  },
  {
    key: ENPS_KEY,
    theme: ENPS_THEME,
    type: 'nps',
    polarity: 'positive',
    text: t(
      'How likely are you to recommend this company as a place to work to a friend?',
      'Qual a probabilidade de você recomendar esta empresa como lugar para trabalhar a um amigo?',
      '¿Qué probabilidad hay de que recomiende esta empresa como lugar de trabajo a un amigo?',
    ),
  },
];

/** The labels of the ends of the agreement scale, the only scale shipped. */
export const AGREEMENT_LABELS = {
  minLabel: t('Strongly disagree', 'Discordo totalmente', 'Totalmente en desacuerdo'),
  maxLabel: t('Strongly agree', 'Concordo totalmente', 'Totalmente de acuerdo'),
} as const;

/** Open questions the templates ship. */
export const SHIPPED_OPEN_QUESTIONS = {
  improve: t('What one change would most improve your day-to-day work?', 'Qual mudança mais melhoraria o seu dia a dia de trabalho?', '¿Qué cambio mejoraría más su día a día en el trabajo?'),
  keep: t('What should we keep doing because it works well?', 'O que devemos continuar fazendo porque funciona bem?', '¿Qué deberíamos seguir haciendo porque funciona bien?'),
  anything: t('Is there anything else you would like to tell us?', 'Há algo mais que você gostaria de nos contar?', '¿Hay algo más que le gustaría contarnos?'),
  enps_reason: t('What is the main reason for your score?', 'Qual o principal motivo da sua nota?', '¿Cuál es el motivo principal de su puntuación?'),
} as const;

/** Headings the general climate template pages its items with on a phone. */
export const SHIPPED_HEADINGS = {
  work: t('Your work', 'O seu trabalho', 'Su trabajo'),
  team: t('Your team and your manager', 'Sua equipe e sua liderança', 'Su equipo y su responsable'),
  company: t('The company', 'A empresa', 'La empresa'),
  open: t('In your own words', 'Com as suas palavras', 'Con sus palabras'),
} as const;
