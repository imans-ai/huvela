/**
 * The one instrument Huvela ships (ADR 0133): "Self-description in five dimensions" (pt:
 * Autodescrição em cinco dimensões), built on the 50-item Big-Five factor markers of the
 * International Personality Item Pool, whose items and scales are in the public domain
 * (https://ipip.ori.org/). The factors keep the source's names; each is the mean of its ten items,
 * on a five-point scale of how accurately a statement describes the Person, reverse-keyed items
 * read from the other end.
 *
 * The English items are IPIP's. The Brazilian Portuguese and Spanish texts are this project's own
 * translations, not verified by anyone: every locale ships as `translated` with no review recorded,
 * so the instrument is offered nowhere until an administrator records a review (forward and back
 * translation by two reviewers) for a locale. In
 * Brazil it is also `unclassified` until a registered professional records a classification. There
 * are no norms: nothing compares a score with anyone else's.
 */
import type { LocalizedText, StoredConditions, StoredDefinition, StoredEvidence, StoredFactor, StoredLocale, StoredRights } from './schema';

const text = (en: string, ptBr: string, es: string): LocalizedText => ({ en, 'pt-br': ptBr, es });

export const SHIPPED_CODE = 'self_description_five';

type Factor = 'extraversion' | 'agreeableness' | 'conscientiousness' | 'emotional_stability' | 'intellect';

interface ShippedItem {
  readonly id: string;
  readonly factor: Factor;
  readonly reverse: boolean;
  readonly text: LocalizedText;
}

/** The 50 items in IPIP's order. */
const ITEMS: readonly ShippedItem[] = [
  { id: 'item_01', factor: 'extraversion', reverse: false, text: text('Am the life of the party.', 'Sou a alma da festa.', 'Soy el alma de la fiesta.') },
  { id: 'item_02', factor: 'agreeableness', reverse: true, text: text('Feel little concern for others.', 'Sinto pouca preocupação com os outros.', 'Siento poca preocupación por los demás.') },
  { id: 'item_03', factor: 'conscientiousness', reverse: false, text: text('Am always prepared.', 'Estou sempre preparado ou preparada.', 'Siempre estoy preparado o preparada.') },
  { id: 'item_04', factor: 'emotional_stability', reverse: true, text: text('Get stressed out easily.', 'Fico estressado ou estressada com facilidade.', 'Me estreso con facilidad.') },
  { id: 'item_05', factor: 'intellect', reverse: false, text: text('Have a rich vocabulary.', 'Tenho um vocabulário rico.', 'Tengo un vocabulario rico.') },
  { id: 'item_06', factor: 'extraversion', reverse: true, text: text('Don\'t talk a lot.', 'Não falo muito.', 'No hablo mucho.') },
  { id: 'item_07', factor: 'agreeableness', reverse: false, text: text('Am interested in people.', 'Tenho interesse pelas pessoas.', 'Me intereso por las personas.') },
  { id: 'item_08', factor: 'conscientiousness', reverse: true, text: text('Leave my belongings around.', 'Deixo minhas coisas espalhadas.', 'Dejo mis cosas por cualquier parte.') },
  { id: 'item_09', factor: 'emotional_stability', reverse: false, text: text('Am relaxed most of the time.', 'Fico tranquilo ou tranquila na maior parte do tempo.', 'Estoy relajado o relajada la mayor parte del tiempo.') },
  { id: 'item_10', factor: 'intellect', reverse: true, text: text('Have difficulty understanding abstract ideas.', 'Tenho dificuldade para entender ideias abstratas.', 'Me cuesta entender las ideas abstractas.') },
  { id: 'item_11', factor: 'extraversion', reverse: false, text: text('Feel comfortable around people.', 'Sinto-me à vontade perto das pessoas.', 'Me siento cómodo o cómoda con la gente.') },
  { id: 'item_12', factor: 'agreeableness', reverse: true, text: text('Insult people.', 'Ofendo as pessoas.', 'Ofendo a la gente.') },
  { id: 'item_13', factor: 'conscientiousness', reverse: false, text: text('Pay attention to details.', 'Presto atenção aos detalhes.', 'Presto atención a los detalles.') },
  { id: 'item_14', factor: 'emotional_stability', reverse: true, text: text('Worry about things.', 'Preocupo-me com as coisas.', 'Me preocupo por las cosas.') },
  { id: 'item_15', factor: 'intellect', reverse: false, text: text('Have a vivid imagination.', 'Tenho uma imaginação viva.', 'Tengo una imaginación viva.') },
  { id: 'item_16', factor: 'extraversion', reverse: true, text: text('Keep in the background.', 'Fico em segundo plano.', 'Me quedo en segundo plano.') },
  { id: 'item_17', factor: 'agreeableness', reverse: false, text: text('Sympathize with others\' feelings.', 'Compreendo os sentimentos dos outros.', 'Comprendo los sentimientos de los demás.') },
  { id: 'item_18', factor: 'conscientiousness', reverse: true, text: text('Make a mess of things.', 'Faço bagunça nas coisas.', 'Hago un desorden con las cosas.') },
  { id: 'item_19', factor: 'emotional_stability', reverse: false, text: text('Seldom feel blue.', 'Raramente me sinto triste.', 'Rara vez me siento triste.') },
  { id: 'item_20', factor: 'intellect', reverse: true, text: text('Am not interested in abstract ideas.', 'Não tenho interesse por ideias abstratas.', 'No me interesan las ideas abstractas.') },
  { id: 'item_21', factor: 'extraversion', reverse: false, text: text('Start conversations.', 'Puxo conversa.', 'Inicio conversaciones.') },
  { id: 'item_22', factor: 'agreeableness', reverse: true, text: text('Am not interested in other people\'s problems.', 'Não tenho interesse pelos problemas dos outros.', 'No me interesan los problemas de los demás.') },
  { id: 'item_23', factor: 'conscientiousness', reverse: false, text: text('Get chores done right away.', 'Faço as tarefas logo.', 'Hago las tareas enseguida.') },
  { id: 'item_24', factor: 'emotional_stability', reverse: true, text: text('Am easily disturbed.', 'Abalo-me com facilidade.', 'Me altero con facilidad.') },
  { id: 'item_25', factor: 'intellect', reverse: false, text: text('Have excellent ideas.', 'Tenho ideias excelentes.', 'Tengo ideas excelentes.') },
  { id: 'item_26', factor: 'extraversion', reverse: true, text: text('Have little to say.', 'Tenho pouco a dizer.', 'Tengo poco que decir.') },
  { id: 'item_27', factor: 'agreeableness', reverse: false, text: text('Have a soft heart.', 'Tenho um coração mole.', 'Tengo un corazón blando.') },
  { id: 'item_28', factor: 'conscientiousness', reverse: true, text: text('Often forget to put things back in their proper place.', 'Muitas vezes esqueço de guardar as coisas no lugar.', 'A menudo olvido devolver las cosas a su sitio.') },
  { id: 'item_29', factor: 'emotional_stability', reverse: true, text: text('Get upset easily.', 'Fico chateado ou chateada com facilidade.', 'Me molesto con facilidad.') },
  { id: 'item_30', factor: 'intellect', reverse: true, text: text('Do not have a good imagination.', 'Não tenho uma boa imaginação.', 'No tengo buena imaginación.') },
  { id: 'item_31', factor: 'extraversion', reverse: false, text: text('Talk to a lot of different people at parties.', 'Converso com muitas pessoas diferentes nas festas.', 'Hablo con mucha gente distinta en las fiestas.') },
  { id: 'item_32', factor: 'agreeableness', reverse: true, text: text('Am not really interested in others.', 'Não me interesso de verdade pelos outros.', 'No me intereso de verdad por los demás.') },
  { id: 'item_33', factor: 'conscientiousness', reverse: false, text: text('Like order.', 'Gosto de ordem.', 'Me gusta el orden.') },
  { id: 'item_34', factor: 'emotional_stability', reverse: true, text: text('Change my mood a lot.', 'Mudo muito de humor.', 'Cambio mucho de humor.') },
  { id: 'item_35', factor: 'intellect', reverse: false, text: text('Am quick to understand things.', 'Entendo as coisas rapidamente.', 'Entiendo las cosas con rapidez.') },
  { id: 'item_36', factor: 'extraversion', reverse: true, text: text('Don\'t like to draw attention to myself.', 'Não gosto de chamar atenção para mim.', 'No me gusta llamar la atención.') },
  { id: 'item_37', factor: 'agreeableness', reverse: false, text: text('Take time out for others.', 'Reservo tempo para os outros.', 'Dedico tiempo a los demás.') },
  { id: 'item_38', factor: 'conscientiousness', reverse: true, text: text('Shirk my duties.', 'Fujo das minhas obrigações.', 'Eludo mis obligaciones.') },
  { id: 'item_39', factor: 'emotional_stability', reverse: true, text: text('Have frequent mood swings.', 'Tenho mudanças de humor frequentes.', 'Tengo cambios de humor frecuentes.') },
  { id: 'item_40', factor: 'intellect', reverse: false, text: text('Use difficult words.', 'Uso palavras difíceis.', 'Uso palabras difíciles.') },
  { id: 'item_41', factor: 'extraversion', reverse: false, text: text('Don\'t mind being the center of attention.', 'Não me importo de ser o centro das atenções.', 'No me importa ser el centro de atención.') },
  { id: 'item_42', factor: 'agreeableness', reverse: false, text: text('Feel others\' emotions.', 'Sinto as emoções dos outros.', 'Siento las emociones de los demás.') },
  { id: 'item_43', factor: 'conscientiousness', reverse: false, text: text('Follow a schedule.', 'Sigo uma programação.', 'Sigo un horario.') },
  { id: 'item_44', factor: 'emotional_stability', reverse: true, text: text('Get irritated easily.', 'Irrito-me com facilidade.', 'Me irrito con facilidad.') },
  { id: 'item_45', factor: 'intellect', reverse: false, text: text('Spend time reflecting on things.', 'Passo tempo refletindo sobre as coisas.', 'Dedico tiempo a reflexionar sobre las cosas.') },
  { id: 'item_46', factor: 'extraversion', reverse: true, text: text('Am quiet around strangers.', 'Fico quieto ou quieta perto de desconhecidos.', 'Soy callado o callada con desconocidos.') },
  { id: 'item_47', factor: 'agreeableness', reverse: false, text: text('Make people feel at ease.', 'Deixo as pessoas à vontade.', 'Hago que la gente se sienta a gusto.') },
  { id: 'item_48', factor: 'conscientiousness', reverse: false, text: text('Am exacting in my work.', 'Sou rigoroso ou rigorosa no meu trabalho.', 'Soy exigente en mi trabajo.') },
  { id: 'item_49', factor: 'emotional_stability', reverse: true, text: text('Often feel blue.', 'Muitas vezes me sinto triste.', 'A menudo me siento triste.') },
  { id: 'item_50', factor: 'intellect', reverse: false, text: text('Am full of ideas.', 'Sou cheio ou cheia de ideias.', 'Estoy lleno o llena de ideas.') },
];

interface FactorText {
  readonly name: LocalizedText;
  readonly lowPole: LocalizedText;
  readonly highPole: LocalizedText;
  readonly sentences: readonly [LocalizedText, LocalizedText, LocalizedText];
}

/** The factors, their two equally valued poles and one sentence per third of the line. No types, no codes on screen. */
const FACTORS: Readonly<Record<Factor, FactorText>> = {
  extraversion: {
    name: text('Extraversion', 'Extroversão', 'Extraversión'),
    lowPole: text('Reserved, recharges alone', 'Reservado, recarrega sozinho', 'Reservado, recarga a solas'),
    highPole: text('Outgoing, recharges with others', 'Expansivo, recarrega com os outros', 'Expansivo, recarga con los demás'),
    sentences: [
      text('You described yourself as someone who prefers quieter settings and fewer, closer conversations.', 'Você se descreveu como alguém que prefere ambientes mais calmos e conversas mais próximas e em menor número.', 'Te describiste como alguien que prefiere ambientes más tranquilos y conversaciones más cercanas y menos numerosas.'),
      text('You described yourself as comfortable both in company and on your own, depending on the moment.', 'Você se descreveu como alguém à vontade tanto em grupo quanto sozinho, conforme o momento.', 'Te describiste como alguien a gusto tanto en compañía como a solas, según el momento.'),
      text('You described yourself as someone who seeks company and enjoys starting conversations.', 'Você se descreveu como alguém que busca companhia e gosta de puxar conversa.', 'Te describiste como alguien que busca compañía y disfruta iniciando conversaciones.'),
    ],
  },
  agreeableness: {
    name: text('Agreeableness', 'Amabilidade', 'Amabilidad'),
    lowPole: text('Direct, keeps a critical distance', 'Direto, mantém distância crítica', 'Directo, mantiene distancia crítica'),
    highPole: text('Warm, tunes in to others', 'Acolhedor, sintoniza com os outros', 'Cálido, sintoniza con los demás'),
    sentences: [
      text('You described yourself as someone who speaks plainly and keeps some distance from other people\'s concerns.', 'Você se descreveu como alguém que fala com franqueza e mantém alguma distância das questões dos outros.', 'Te describiste como alguien que habla con franqueza y mantiene cierta distancia de los asuntos de los demás.'),
      text('You described yourself as attentive to others while keeping your own view.', 'Você se descreveu como alguém atento aos outros sem deixar de lado o próprio ponto de vista.', 'Te describiste como alguien atento a los demás sin dejar de lado tu propio punto de vista.'),
      text('You described yourself as someone who notices how others feel and makes time for them.', 'Você se descreveu como alguém que percebe como os outros se sentem e reserva tempo para eles.', 'Te describiste como alguien que percibe cómo se sienten los demás y les dedica tiempo.'),
    ],
  },
  conscientiousness: {
    name: text('Conscientiousness', 'Conscienciosidade', 'Responsabilidad'),
    lowPole: text('Flexible, goes with the flow', 'Flexível, segue o fluxo', 'Flexible, se deja llevar'),
    highPole: text('Planned, follows a routine', 'Planejado, segue uma rotina', 'Planificado, sigue una rutina'),
    sentences: [
      text('You described yourself as someone who adapts as things happen rather than following a fixed plan.', 'Você se descreveu como alguém que se adapta conforme as coisas acontecem, em vez de seguir um plano fixo.', 'Te describiste como alguien que se adapta a medida que pasan las cosas en lugar de seguir un plan fijo.'),
      text('You described yourself as organised in some things and relaxed about others.', 'Você se descreveu como organizado em algumas coisas e mais solto em outras.', 'Te describiste como organizado en algunas cosas y más relajado en otras.'),
      text('You described yourself as someone who likes order, plans ahead and finishes tasks promptly.', 'Você se descreveu como alguém que gosta de ordem, planeja com antecedência e conclui as tarefas logo.', 'Te describiste como alguien a quien le gusta el orden, planifica con antelación y termina pronto las tareas.'),
    ],
  },
  emotional_stability: {
    name: text('Emotional Stability', 'Estabilidade Emocional', 'Estabilidad Emocional'),
    lowPole: text('Responsive, feels things strongly', 'Sensível, sente as coisas com intensidade', 'Sensible, siente las cosas con intensidad'),
    highPole: text('Even, steady through changes', 'Constante, estável nas mudanças', 'Constante, estable ante los cambios'),
    sentences: [
      text('You described yourself as someone whose mood responds strongly to what happens around you.', 'Você se descreveu como alguém cujo humor responde com intensidade ao que acontece ao redor.', 'Te describiste como alguien cuyo ánimo responde con intensidad a lo que ocurre a tu alrededor.'),
      text('You described yourself as calm most of the time, with ups and downs in some situations.', 'Você se descreveu como tranquilo na maior parte do tempo, com altos e baixos em algumas situações.', 'Te describiste como tranquilo la mayor parte del tiempo, con altibajos en algunas situaciones.'),
      text('You described yourself as someone who stays even and relaxed through most situations.', 'Você se descreveu como alguém que se mantém constante e tranquilo na maioria das situações.', 'Te describiste como alguien que se mantiene constante y tranquilo en la mayoría de las situaciones.'),
    ],
  },
  intellect: {
    name: text('Intellect/Imagination', 'Intelecto/Imaginação', 'Intelecto/Imaginación'),
    lowPole: text('Practical, grounded in the concrete', 'Prático, voltado ao concreto', 'Práctico, centrado en lo concreto'),
    highPole: text('Imaginative, drawn to ideas', 'Imaginativo, atraído por ideias', 'Imaginativo, atraído por las ideas'),
    sentences: [
      text('You described yourself as someone who prefers concrete, practical matters to abstract ones.', 'Você se descreveu como alguém que prefere assuntos concretos e práticos aos abstratos.', 'Te describiste como alguien que prefiere los asuntos concretos y prácticos a los abstractos.'),
      text('You described yourself as interested in ideas when they connect to what you do.', 'Você se descreveu como alguém interessado em ideias quando elas se ligam ao que você faz.', 'Te describiste como alguien interesado en las ideas cuando se relacionan con lo que haces.'),
      text('You described yourself as someone who enjoys ideas, imagination and reflecting on things.', 'Você se descreveu como alguém que gosta de ideias, de imaginação e de refletir sobre as coisas.', 'Te describiste como alguien que disfruta de las ideas, la imaginación y la reflexión.'),
    ],
  },
};

const FACTOR_ORDER: readonly Factor[] = ['extraversion', 'agreeableness', 'conscientiousness', 'emotional_stability', 'intellect'];

export const SHIPPED_FACTORS: readonly StoredFactor[] = FACTOR_ORDER.map(factor => ({
  code: factor,
  ...FACTORS[factor],
  items: ITEMS.filter(item => item.factor === factor).map(item => ({ item: item.id, reverse: item.reverse })),
}));

export const SHIPPED_DEFINITION: StoredDefinition = {
  instructions: text(
    'Describe yourself as you generally are now, not as you wish to be in the future, and as you honestly see yourself. There are no right or wrong answers.',
    'Descreva-se como você é em geral hoje, não como gostaria de ser no futuro, e como você se vê honestamente. Não há respostas certas ou erradas.',
    'Descríbete como eres en general hoy, no como te gustaría ser en el futuro, y como te ves honestamente. No hay respuestas correctas ni incorrectas.',
  ),
  scaleLabels: [
    text('Very inaccurate', 'Nada a ver comigo', 'Nada que ver conmigo'),
    text('Moderately inaccurate', 'Pouco a ver comigo', 'Poco que ver conmigo'),
    text('Neither accurate nor inaccurate', 'Nem uma coisa nem outra', 'Ni una cosa ni otra'),
    text('Moderately accurate', 'Tem a ver comigo', 'Tiene que ver conmigo'),
    text('Very accurate', 'Tem tudo a ver comigo', 'Tiene todo que ver conmigo'),
  ],
  items: ITEMS.map(item => ({ id: item.id, text: item.text })),
};

export const SHIPPED_NAME = text('Self-description in five dimensions', 'Autodescrição em cinco dimensões', 'Autodescripción en cinco dimensiones');

export const SHIPPED_PURPOSE = text(
  'A self-description for your own development: how you see yourself today on five broad dimensions.',
  'Uma autodescrição para o seu desenvolvimento: como você se vê hoje em cinco dimensões amplas.',
  'Una autodescripción para tu propio desarrollo: cómo te ves hoy en cinco dimensiones amplias.',
);

export const SHIPPED_CREDIT = text(
  'Built on the 50-item Big-Five factor markers of the International Personality Item Pool (ipip.ori.org), in the public domain.',
  'Construído sobre os 50 itens marcadores dos cinco grandes fatores do International Personality Item Pool (ipip.ori.org), de domínio público.',
  'Construido sobre los 50 ítems marcadores de los cinco grandes factores del International Personality Item Pool (ipip.ori.org), de dominio público.',
);

export const SHIPPED_CONSTRUCTS: readonly LocalizedText[] = FACTOR_ORDER.map(factor => FACTORS[factor].name);

export const SHIPPED_RIGHTS: StoredRights = {
  basis: 'public_domain',
  licensor: 'International Personality Item Pool',
  licenceDocumentId: null,
  validUntil: null,
  attestedBy: 'huvela',
  attestedOn: '2026-11-14',
  storeItems: true,
  apply: true,
  report: true,
};

export const SHIPPED_EVIDENCE: StoredEvidence = {
  summary: text(
    'The IPIP 50-item factor markers measure the five broad factors of the lexical Big-Five tradition. Their English version is widely used in research.',
    'Os 50 itens marcadores do IPIP medem os cinco grandes fatores da tradição léxica. A versão em inglês é muito usada em pesquisa.',
    'Los 50 ítems marcadores del IPIP miden los cinco grandes factores de la tradición léxica. Su versión en inglés se usa mucho en investigación.',
  ),
  references: ['Goldberg, L. R. (1992). The development of markers for the Big-Five factor structure. Psychological Assessment, 4, 26-42.', 'https://ipip.ori.org/'],
  populations: text(
    'Studied mostly in English-speaking adult samples. No Brazilian validation study of an IPIP instrument was found; the translations here are unverified.',
    'Estudado sobretudo com adultos de língua inglesa. Não foi encontrado estudo de validação brasileiro de um instrumento IPIP; as traduções aqui não foram verificadas.',
    'Estudiado sobre todo con adultos de habla inglesa. No se encontró un estudio de validación brasileño de un instrumento IPIP; las traducciones aquí no están verificadas.',
  ),
  languages: ['en'],
  doesNotShow: text(
    'It does not show how well you do your job, your abilities or your health, and it is not a psychological test or a diagnosis. There are no norms: it compares you with nobody.',
    'Não mostra como você faz o seu trabalho, as suas capacidades ou a sua saúde, e não é um teste psicológico nem um diagnóstico. Não há normas: não compara você com ninguém.',
    'No muestra cómo haces tu trabajo, tus capacidades ni tu salud, y no es un test psicológico ni un diagnóstico. No hay normas: no te compara con nadie.',
  ),
};

/** Every locale ships as an unreviewed translation: offered nowhere until a review is recorded. */
export const SHIPPED_LOCALES: readonly StoredLocale[] = [
  { locale: 'en', status: 'translated' },
  { locale: 'pt-br', status: 'translated' },
  { locale: 'es', status: 'translated' },
];

export const SHIPPED_CONDITIONS: StoredConditions = { minutes: 10, mode: 'self_administered', minimumAge: 18 };

export const SHIPPED_DISCLAIMER = text(
  'This is how you described yourself on the day you answered. It is a self-description for your development, built on public-domain items, with no norms and no validation for any decision about you.',
  'Isto é como você se descreveu no dia em que respondeu. É uma autodescrição para o seu desenvolvimento, construída sobre itens de domínio público, sem normas e sem validação para nenhuma decisão sobre você.',
  'Así te describiste el día en que respondiste. Es una autodescripción para tu desarrollo, construida sobre ítems de dominio público, sin normas y sin validación para ninguna decisión sobre ti.',
);
