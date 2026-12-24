/**
 * The shared demo story: Grupo Taruvel, the fictional group every screen shows in development.
 * Written once and never edited: a module adds its own facts in its own `demo.ts`, under keys of
 * its own, reading the cast and structure declared here.
 *
 * - Three Legal Entities: Taruvel Indústria e Comércio S.A. (head office in São Paulo, plant in
 *   Manaus, another time zone, shifts and night work), Taruvel Logística Ltda. (Curitiba) and
 *   Taruvel Europa, Unipessoal Lda. (Lisbon, `generic` pack, euro).
 * - Units: Group → Operations (Manaus Plant: Production, Maintenance, Quality; Logistics),
 *   Commercial (Sales, Marketing, Europe Sales), Corporate (People, Finance, Technology). Quality
 *   has no head; Maintenance has an Acting Manager while its head is on leave.
 * - About seventy Employment Relationships of every kind over four management levels, with the
 *   named cases of `cases` each played by a different person. The newcomers come last: two
 *   more pre-hires and an intern, all three still drafts; a recent hire on a 45 + 45 day trial
 *   contract; and an employee in Curitiba.
 * - Personas: six members of the cast (administrator, HR generalist, payroll analyst, payroll
 *   approver, manager, employee) and one Host User who is nobody in the cast (the external payroll
 *   processor's contact).
 * - Dates are offsets from the anchor date, which the runner captures once per Organization.
 *
 * Everything here is fictional. "Taruvel" and the names of the school, agency, training entity and
 * contractor company were checked against company registries and a web search when the story was
 * written (no match). Streets are invented in real cities, phone numbers use area code `00` (no
 * real line has it), e-mail domains end in `.example` (RFC 2606), and tax numbers come from the
 * deterministic generator, with the group's company numbers checked against public registries.
 * Names of people are common names that belong to no public figure. Official codes (CBO, Worker
 * Categories, municipality codes) are not here: seeds take them from the serving pack's datasets.
 */
import { fictionalCnpj, fictionalCnpjRoot, cnpjOf, fictionalCpf, fictionalNif } from './domain/numbers';
import type {
  CostShare, DateOffset, PersonName, Story, StoryPerson, StoryRelationship, TaxIdentifier,
} from './domain/story';

const EMAIL_DOMAIN = 'taruvel.example';

const plain = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, '');

/** `given.lastsurname`, ASCII. */
const localPart = (name: PersonName) => `${plain(name.given.split(' ')[0]!)}.${plain(name.family.split(' ').at(-1)!)}`;

// ---------------------------------------------------------------------------------------------
// Structure

const INDUSTRIA_ROOT = fictionalCnpjRoot('legal-entity:taruvel-industria');
const LOGISTICA_ROOT = fictionalCnpjRoot('legal-entity:taruvel-logistica');
const EUROPA_NIF = fictionalNif('legal-entity:taruvel-europa', 'company');

const cnpj = (value: string): TaxIdentifier => ({ scheme: 'cnpj', value });

const structure = {
  group: { key: 'group:taruvel', name: 'Grupo Taruvel', emailDomain: EMAIL_DOMAIN },

  legalEntities: [
    {
      key: 'legal-entity:taruvel-industria',
      legalName: 'Taruvel Indústria e Comércio S.A.',
      tradeName: 'Taruvel',
      country: 'BR',
      pack: 'br',
      currency: 'BRL',
      taxId: cnpj(cnpjOf(INDUSTRIA_ROOT, 1)),
      timeZone: 'America/Sao_Paulo',
      founded: { years: -18, months: -4 },
    },
    {
      key: 'legal-entity:taruvel-logistica',
      legalName: 'Taruvel Logística Ltda.',
      tradeName: 'Taruvel Logística',
      country: 'BR',
      pack: 'br',
      currency: 'BRL',
      taxId: cnpj(cnpjOf(LOGISTICA_ROOT, 1)),
      timeZone: 'America/Sao_Paulo',
      founded: { years: -9, months: -7 },
    },
    {
      key: 'legal-entity:taruvel-europa',
      legalName: 'Taruvel Europa, Unipessoal Lda.',
      tradeName: 'Taruvel Europa',
      country: 'PT',
      pack: 'generic',
      currency: 'EUR',
      taxId: { scheme: 'nif', value: EUROPA_NIF },
      timeZone: 'Europe/Lisbon',
      founded: { years: -3, months: -2 },
    },
  ],

  establishments: [
    {
      key: 'establishment:sao-paulo',
      legalEntity: 'legal-entity:taruvel-industria',
      name: 'Sede São Paulo',
      headOffice: true,
      taxId: cnpj(cnpjOf(INDUSTRIA_ROOT, 1)),
      address: { street: 'Avenida Quelinto Dorvale', number: '1450', district: 'Vila Olímpia', city: 'São Paulo', subdivision: 'SP', postalCode: '04551-000', country: 'BR' },
      timeZone: 'America/Sao_Paulo',
      opened: { years: -18, months: -4 },
    },
    {
      key: 'establishment:manaus',
      legalEntity: 'legal-entity:taruvel-industria',
      name: 'Fábrica Manaus',
      headOffice: false,
      taxId: cnpj(cnpjOf(INDUSTRIA_ROOT, 2)),
      address: { street: 'Avenida Brivale Aramiri', number: '3200', district: 'Distrito Industrial', city: 'Manaus', subdivision: 'AM', postalCode: '69075-000', country: 'BR' },
      timeZone: 'America/Manaus',
      opened: { years: -12, months: -1 },
    },
    {
      key: 'establishment:curitiba',
      legalEntity: 'legal-entity:taruvel-logistica',
      name: 'Centro de Distribuição Curitiba',
      headOffice: true,
      taxId: cnpj(cnpjOf(LOGISTICA_ROOT, 1)),
      address: { street: 'Rua Lumareto Quintal', number: '780', district: 'Cidade Industrial', city: 'Curitiba', subdivision: 'PR', postalCode: '81450-000', country: 'BR' },
      timeZone: 'America/Sao_Paulo',
      opened: { years: -9, months: -7 },
    },
    {
      key: 'establishment:lisboa',
      legalEntity: 'legal-entity:taruvel-europa',
      name: 'Escritório Lisboa',
      headOffice: true,
      taxId: { scheme: 'nif', value: EUROPA_NIF },
      address: { street: 'Rua dos Codavéis', number: '41', district: null, city: 'Lisboa', subdivision: 'Lisboa', postalCode: '1050-000', country: 'PT' },
      timeZone: 'Europe/Lisbon',
      opened: { years: -3, months: -2 },
    },
  ],

  workLocations: [
    { key: 'work-location:sao-paulo-office', establishment: 'establishment:sao-paulo', name: 'Escritório Vila Olímpia', kind: 'office' },
    { key: 'work-location:manaus-plant', establishment: 'establishment:manaus', name: 'Fábrica — chão de fábrica', kind: 'plant' },
    { key: 'work-location:manaus-office', establishment: 'establishment:manaus', name: 'Fábrica — prédio administrativo', kind: 'office' },
    { key: 'work-location:curitiba-warehouse', establishment: 'establishment:curitiba', name: 'Armazém CIC', kind: 'warehouse' },
    { key: 'work-location:lisboa-office', establishment: 'establishment:lisboa', name: 'Escritório Avenidas Novas', kind: 'office' },
  ],

  units: [
    { key: 'unit:group', name: 'Grupo Taruvel', parent: null, head: 'relationship:ceo' },
    { key: 'unit:operations', name: 'Operações', parent: 'unit:group', head: 'relationship:operations-director' },
    { key: 'unit:manaus-plant', name: 'Fábrica Manaus', parent: 'unit:operations', head: 'relationship:plant-manager' },
    { key: 'unit:production', name: 'Produção', parent: 'unit:manaus-plant', head: 'relationship:production-coordinator' },
    { key: 'unit:maintenance', name: 'Manutenção', parent: 'unit:manaus-plant', head: 'relationship:maintenance-coordinator' },
    { key: 'unit:quality', name: 'Qualidade', parent: 'unit:manaus-plant', head: null },
    { key: 'unit:logistics', name: 'Logística', parent: 'unit:operations', head: 'relationship:logistics-manager' },
    { key: 'unit:commercial', name: 'Comercial', parent: 'unit:group', head: 'relationship:commercial-director' },
    { key: 'unit:sales', name: 'Vendas', parent: 'unit:commercial', head: 'relationship:sales-manager' },
    { key: 'unit:marketing', name: 'Marketing', parent: 'unit:commercial', head: 'relationship:marketing-coordinator' },
    { key: 'unit:europe-sales', name: 'Vendas Europa', parent: 'unit:commercial', head: 'relationship:europe-manager' },
    { key: 'unit:corporate', name: 'Corporativo', parent: 'unit:group', head: 'relationship:corporate-director' },
    { key: 'unit:people', name: 'Pessoas', parent: 'unit:corporate', head: 'relationship:people-manager' },
    { key: 'unit:finance', name: 'Finanças', parent: 'unit:corporate', head: 'relationship:finance-manager' },
    { key: 'unit:technology', name: 'Tecnologia', parent: 'unit:corporate', head: 'relationship:technology-manager' },
  ],

  jobs: [
    { key: 'job:chief-executive', title: 'Diretor(a)-Presidente', usableAsFunction: false },
    { key: 'job:director', title: 'Diretor(a)', usableAsFunction: false },
    { key: 'job:manager', title: 'Gerente', usableAsFunction: false },
    { key: 'job:coordinator', title: 'Coordenador(a)', usableAsFunction: false },
    { key: 'job:production-operator', title: 'Operador(a) de Produção', usableAsFunction: false },
    { key: 'job:maintenance-technician', title: 'Técnico(a) de Manutenção', usableAsFunction: false },
    { key: 'job:quality-analyst', title: 'Analista de Qualidade', usableAsFunction: false },
    { key: 'job:forklift-operator', title: 'Operador(a) de Empilhadeira', usableAsFunction: false },
    { key: 'job:sales-representative', title: 'Representante Comercial', usableAsFunction: false },
    { key: 'job:marketing-analyst', title: 'Analista de Marketing', usableAsFunction: false },
    { key: 'job:hr-analyst', title: 'Analista de Recursos Humanos', usableAsFunction: false },
    { key: 'job:payroll-analyst', title: 'Analista de Departamento Pessoal', usableAsFunction: false },
    { key: 'job:accountant', title: 'Contador(a)', usableAsFunction: false },
    { key: 'job:software-developer', title: 'Desenvolvedor(a) de Software', usableAsFunction: false },
    { key: 'job:administrative-assistant', title: 'Assistente Administrativo(a)', usableAsFunction: false },
    { key: 'job:industrial-apprentice', title: 'Aprendiz Industrial', usableAsFunction: false },
    { key: 'job:shift-leader', title: 'Líder de Turno', usableAsFunction: true },
  ],

  costCentres: [
    { key: 'cost-centre:administration', code: 'CC-100', name: 'Administração', legalEntity: 'legal-entity:taruvel-industria' },
    { key: 'cost-centre:commercial', code: 'CC-200', name: 'Comercial', legalEntity: 'legal-entity:taruvel-industria' },
    { key: 'cost-centre:manaus-production', code: 'CC-300', name: 'Produção Manaus', legalEntity: 'legal-entity:taruvel-industria' },
    { key: 'cost-centre:maintenance', code: 'CC-310', name: 'Manutenção', legalEntity: 'legal-entity:taruvel-industria' },
    { key: 'cost-centre:logistics', code: 'CC-400', name: 'Logística', legalEntity: 'legal-entity:taruvel-logistica' },
    { key: 'cost-centre:lisboa', code: 'CC-500', name: 'Lisboa', legalEntity: 'legal-entity:taruvel-europa' },
  ],

  externalParties: [
    { key: 'external-party:instituto-aramiri', kind: 'school', name: 'Instituto Técnico Aramiri', country: 'BR', taxId: cnpj(fictionalCnpj('external-party:instituto-aramiri')) },
    { key: 'external-party:quelinto-servicos', kind: 'staffing_agency', name: 'Quelinto Serviços Terceirizados Ltda.', country: 'BR', taxId: cnpj(fictionalCnpj('external-party:quelinto-servicos', { alphanumeric: true })) },
    { key: 'external-party:centro-brivale', kind: 'training_entity', name: 'Centro de Formação Profissional Brivale', country: 'BR', taxId: cnpj(fictionalCnpj('external-party:centro-brivale')) },
    { key: 'external-party:neves-codavel', kind: 'contractor_company', name: 'Neves Codavel Tecnologia Ltda.', country: 'BR', taxId: cnpj(fictionalCnpj('external-party:neves-codavel', { alphanumeric: true })) },
  ],
} satisfies Pick<Story, 'group' | 'legalEntities' | 'establishments' | 'workLocations' | 'units' | 'jobs' | 'costCentres' | 'externalParties'>;

// ---------------------------------------------------------------------------------------------
// Cast

interface PersonInput {
  readonly given: string;
  readonly family: string;
  readonly social?: PersonName;
  /** Age at the anchor date, in years and days. */
  readonly age: readonly [number, number];
  /** Default `BR`. */
  readonly nationality?: string;
  /** Lives and works in Portugal: holds a NIF (and a CPF too when Brazilian). */
  readonly portugal?: boolean;
}

let phoneSequence = 0;

function person(slug: string, input: PersonInput): StoryPerson {
  phoneSequence += 1;
  const key = `person:${slug}`;
  const nationality = input.nationality ?? 'BR';
  const identifiers: TaxIdentifier[] = [];
  if (nationality === 'BR') identifiers.push({ scheme: 'cpf', value: fictionalCpf(key) });
  if (input.portugal) identifiers.push({ scheme: 'nif', value: fictionalNif(key, 'person') });
  const sequence = String(phoneSequence).padStart(4, '0');
  const civilName = { given: input.given, family: input.family };
  return {
    key,
    civilName,
    socialName: input.social ?? null,
    birthDate: { years: -input.age[0], days: -input.age[1] },
    nationality,
    identifiers,
    personalEmail: `${localPart(input.social ?? civilName)}@mail.example`,
    personalPhone: input.portugal ? `+351 000 000 ${sequence.slice(1)}` : `+55 00 90000-${sequence}`,
  };
}

const persons = [
  // Corporate and leadership, São Paulo
  person('helena-vasconcelos', { given: 'Helena', family: 'Vasconcelos Prado', age: [54, 120] }),
  person('marcos-quintela', { given: 'Marcos', family: 'Tavares Quintela', age: [49, 33] }),
  person('patricia-abreu', { given: 'Patrícia', family: 'Nogueira Abreu', age: [46, 201] }),
  person('rogerio-lacerda', { given: 'Rogério', family: 'Bastos Lacerda', age: [51, 87] }),
  person('claudia-rocha', { given: 'Cláudia', family: 'Fernandes Rocha', age: [44, 15] }),
  person('bruno-saldanha', { given: 'Bruno', family: 'Teixeira Saldanha', age: [33, 260] }),
  person('larissa-dias', { given: 'Larissa', family: 'Monteiro Dias', age: [31, 74] }),
  person('renata-viana', { given: 'Renata', family: 'Cordeiro Viana', age: [43, 162] }),
  person('thiago-campos', { given: 'Thiago', family: 'Rezende Campos', age: [27, 190] }),
  person('mariana-carvalho', { given: 'Mariana', family: 'Lopes Carvalho', age: [21, 45] }),
  person('eduardo-ribas', { given: 'Eduardo', family: 'Pacheco Ribas', age: [47, 310] }),
  person('simone-guimaraes', { given: 'Simone', family: 'Barreto Guimarães', age: [39, 128] }),
  person('gustavo-siqueira', { given: 'Gustavo', family: 'Henrique Siqueira', age: [29, 5] }),
  person('marcia-toledo', { given: 'Márcia', family: 'Kaminski Toledo', age: [38, 222] }),
  person('fernanda-coutinho', { given: 'Fernanda', family: 'Aguiar Coutinho', age: [41, 99] }),
  person('lucas-ferraz', { given: 'Lucas', family: 'Matsumoto Ferraz', age: [30, 160] }),
  person('rafaela-lins', { given: 'Rafael', family: 'Moreira Lins', social: { given: 'Rafaela', family: 'Moreira Lins' }, age: [28, 300] }),
  person('diego-neves', { given: 'Diego', family: 'Albuquerque Neves', age: [35, 18] }),
  person('isabela-vieira', { given: 'Isabela', family: 'Cardoso Vieira', age: [26, 140] }),
  person('jonas-melo', { given: 'Jonas', family: 'Saraiva Melo', age: [32, 211] }),
  person('renato-paiva', { given: 'Renato', family: 'Figueiredo Paiva', age: [43, 57] }),
  person('aline-moraes', { given: 'Aline', family: 'Duarte Moraes', age: [34, 9] }),
  person('felipe-brandao', { given: 'Felipe', family: 'Castro Brandão', age: [29, 177] }),
  person('juliana-nascimento', { given: 'Juliana', family: 'Prates Nascimento', age: [36, 250] }),
  person('vinicius-pires', { given: 'Vinícius', family: 'Oliveira Pires', age: [31, 66] }),
  person('camila-valadares', { given: 'Camila', family: 'Reis Valadares', age: [37, 333] }),
  person('pedro-sobral', { given: 'Pedro', family: 'Antunes Sobral', age: [38, 101] }),
  person('beatriz-fontes', { given: 'Beatriz', family: 'Okada Fontes', age: [32, 23] }),
  // Europe Sales, Lisbon
  person('joana-martins', { given: 'Joana', family: 'Ferreira Martins', nationality: 'PT', portugal: true, age: [42, 140] }),
  person('tiago-almeida', { given: 'Tiago', family: 'Sousa Almeida', nationality: 'PT', portugal: true, age: [30, 288] }),
  person('amelie-durand', { given: 'Amélie', family: 'Durand', nationality: 'FR', portugal: true, age: [33, 61] }),
  person('luana-correia', { given: 'Luana', family: 'Batista Correia', portugal: true, age: [29, 190] }),
  person('rui-pinto', { given: 'Rui', family: 'Carvalho Pinto', nationality: 'PT', portugal: true, age: [45, 12] }),
  // Manaus Plant
  person('sergio-bezerra', { given: 'Sérgio', family: 'Amorim Bezerra', age: [48, 145] }),
  person('adriana-cavalcante', { given: 'Adriana', family: 'Mota Cavalcante', age: [40, 77] }),
  person('francisco-uchoa', { given: 'Francisco', family: 'das Chagas Uchôa', age: [44, 230] }),
  person('raimunda-bentes', { given: 'Raimunda', family: 'Nonata Bentes', age: [42, 19] }),
  person('josue-tenorio', { given: 'Josué', family: 'Ramos Tenório', age: [27, 99] }),
  person('kelly-batalha', { given: 'Kelly Cristina', family: 'Batalha', age: [30, 205] }),
  person('kelly-batalha-duplicate', { given: 'Kelly Christina', family: 'Batalha', age: [30, 205] }),
  person('antonio-farias', { given: 'Antônio Edson', family: 'Farias', age: [52, 300] }),
  person('gleice-pantoja', { given: 'Gleice Kelly', family: 'Pantoja', age: [25, 66] }),
  person('wellington-marinho', { given: 'Wellington', family: 'Sena Marinho', age: [35, 150] }),
  person('cleide-arruda', { given: 'Cleide Maria', family: 'Arruda', age: [46, 3] }),
  person('elaine-sarmento', { given: 'Elaine', family: 'Coelho Sarmento', age: [28, 260] }),
  person('jefferson-lobo', { given: 'Jefferson', family: 'Saraiva Lobo', age: [24, 180] }),
  person('taynara-picanco', { given: 'Taynara', family: 'Gomes Picanço', age: [23, 40] }),
  person('edivaldo-facanha', { given: 'Edivaldo', family: 'Brito Façanha', age: [39, 310] }),
  person('kaua-mendonca', { given: 'Kauã', family: 'Ribeiro Mendonça', age: [19, 70] }),
  person('helio-monteverde', { given: 'Hélio', family: 'Braga Monteverde', age: [50, 200] }),
  person('marcelo-bittencourt', { given: 'Marcelo', family: 'Queiroz Bittencourt', age: [41, 133] }),
  person('rosangela-andrade', { given: 'Rosângela', family: 'Freitas Andrade', age: [37, 280] }),
  person('paulo-damasceno', { given: 'Paulo Roberto', family: 'Damasceno', age: [45, 55] }),
  person('priscila-maia', { given: 'Priscila', family: 'Barros Maia', age: [34, 170] }),
  person('leandro-fonseca', { given: 'Leandro', family: 'Maia Fonseca', age: [36, 95] }),
  person('vanessa-lobato', { given: 'Vanessa', family: 'Rocha Lobato', age: [38, 41] }),
  person('sebastiao-lago', { given: 'Sebastião', family: 'Pinheiro Lago', age: [55, 160] }),
  person('jaqueline-assis', { given: 'Jaqueline', family: 'Corrêa Assis', age: [33, 315] }),
  person('ronivaldo-guerra', { given: 'Ronivaldo', family: 'Teles Guerra', age: [41, 8] }),
  // Logistics, Curitiba
  person('ricardo-kowalski', { given: 'Ricardo', family: 'Schmitt Kowalski', age: [46, 212] }),
  person('anderson-wolff', { given: 'Anderson', family: 'Wolff Pereira', age: [34, 60] }),
  person('daniela-hoffmann', { given: 'Daniela', family: 'Zanetti Hoffmann', age: [29, 140] }),
  person('cristiano-rech', { given: 'Cristiano', family: 'Bortolini Rech', age: [40, 251] }),
  // A candidate of the recruiting area, with no relationship
  person('otavio-barreto', { given: 'Otávio', family: 'Lemos Barreto', age: [28, 120] }),
  // The newcomers of the journeys, assets, occupational-health and recruiting shares
  person('anselmo-valente', { given: 'Anselmo', family: 'Peixoto Valente', age: [26, 35] }),
  person('ines-vilar', { given: 'Inês', family: 'Barroso Vilar', nationality: 'PT', portugal: true, age: [28, 215] }),
  person('leticia-camargo', { given: 'Letícia', family: 'Nobre Camargo', age: [21, 150] }),
  person('murilo-reinaldo', { given: 'Murilo', family: 'Sampaio Reinaldo', age: [24, 90] }),
  person('gilberto-moser', { given: 'Gilberto', family: 'Zanella Moser', age: [38, 270] }),
] as const satisfies readonly StoryPerson[];

const personByKey = new Map<string, StoryPerson>(persons.map(item => [item.key, item]));

interface RelationshipInput {
  readonly person: string;
  readonly legalEntity?: 'industria' | 'logistica' | 'europa';
  readonly kind?: StoryRelationship['kind'];
  readonly job: string | null;
  readonly unit: string;
  /** Default: the unit's usual site, from `site`. */
  readonly site: 'sao-paulo' | 'manaus-plant' | 'manaus-office' | 'curitiba' | 'lisboa' | 'remote';
  readonly start: DateOffset;
  readonly end?: DateOffset;
  readonly endReason?: StoryRelationship['endReason'];
  readonly categoryHint?: 'apprentice';
  readonly contractHint?: 'trial';
  readonly function?: string;
  readonly manager?: string;
  readonly contractCoordinator?: string;
  readonly externalParty?: string;
  readonly transferredFrom?: string;
  readonly recognisedServiceFrom?: DateOffset;
  readonly costAllocation?: readonly CostShare[];
  readonly schedule?: StoryRelationship['schedule'];
  /** For a second relationship of the same person, whose address must differ from the first. */
  readonly workEmailLocalPart?: string;
  /** A hire still being prepared: the relationship is a draft, not yet confirmed. Default: confirmed. */
  readonly draft?: boolean;
}

const SITES = {
  'sao-paulo': { establishment: 'establishment:sao-paulo', workLocation: 'work-location:sao-paulo-office', legalEntity: 'industria', cost: 'cost-centre:administration' },
  'manaus-plant': { establishment: 'establishment:manaus', workLocation: 'work-location:manaus-plant', legalEntity: 'industria', cost: 'cost-centre:manaus-production' },
  'manaus-office': { establishment: 'establishment:manaus', workLocation: 'work-location:manaus-office', legalEntity: 'industria', cost: 'cost-centre:manaus-production' },
  'curitiba': { establishment: 'establishment:curitiba', workLocation: 'work-location:curitiba-warehouse', legalEntity: 'logistica', cost: 'cost-centre:logistics' },
  'lisboa': { establishment: 'establishment:lisboa', workLocation: 'work-location:lisboa-office', legalEntity: 'europa', cost: 'cost-centre:lisboa' },
  'remote': { establishment: 'establishment:sao-paulo', workLocation: null, legalEntity: 'industria', cost: 'cost-centre:administration' },
} as const;

function relationship(slug: string, input: RelationshipInput): StoryRelationship {
  const site = SITES[input.site];
  const legalEntity = input.legalEntity ?? site.legalEntity;
  const owner = personByKey.get(`person:${input.person}`);
  if (!owner) throw new TypeError(`The demo story has no person "${input.person}"`);
  return {
    key: `relationship:${slug}`,
    person: owner.key,
    legalEntity: `legal-entity:taruvel-${legalEntity}`,
    kind: input.kind ?? 'employee',
    categoryHint: input.categoryHint ?? null,
    contractHint: input.contractHint ?? null,
    job: input.job ? `job:${input.job}` : null,
    function: input.function ? `job:${input.function}` : null,
    unit: `unit:${input.unit}`,
    establishment: site.establishment,
    workLocation: site.workLocation,
    manager: input.manager ? `relationship:${input.manager}` : null,
    contractCoordinator: input.contractCoordinator ? `relationship:${input.contractCoordinator}` : null,
    externalParty: input.externalParty ? `external-party:${input.externalParty}` : null,
    start: input.start,
    end: input.end ?? null,
    endReason: input.endReason ?? null,
    transferredFrom: input.transferredFrom ? `relationship:${input.transferredFrom}` : null,
    recognisedServiceFrom: input.recognisedServiceFrom ?? null,
    costAllocation: input.costAllocation ?? [{ costCentre: site.cost, share: '1' }],
    schedule: input.schedule ?? (input.site === 'manaus-plant' ? 'day_shift' : 'office'),
    workEmail: `${input.workEmailLocalPart ?? localPart(owner.socialName ?? owner.civilName)}@${EMAIL_DOMAIN}`,
    draft: input.draft ?? false,
  };
}

const commercial = [{ costCentre: 'cost-centre:commercial', share: '1' }] as const;
const maintenanceCost = [{ costCentre: 'cost-centre:maintenance', share: '1' }] as const;

const relationships = [
  // Level 1 and 2: the group's leadership, São Paulo
  relationship('ceo', { person: 'helena-vasconcelos', kind: 'officer', job: 'chief-executive', unit: 'group', site: 'sao-paulo', start: { years: -11, months: -3 } }),
  relationship('operations-director', { person: 'marcos-quintela', job: 'director', unit: 'operations', site: 'sao-paulo', start: { years: -8, days: -40 } }),
  relationship('commercial-director', { person: 'patricia-abreu', job: 'director', unit: 'commercial', site: 'sao-paulo', start: { years: -6, months: -5 }, costAllocation: commercial }),
  relationship('corporate-director', { person: 'rogerio-lacerda', job: 'director', unit: 'corporate', site: 'sao-paulo', start: { years: -10, months: -1 } }),

  // People
  relationship('people-manager', { person: 'claudia-rocha', job: 'manager', unit: 'people', site: 'sao-paulo', start: { years: -7, months: -2 } }),
  relationship('hr-analyst', { person: 'bruno-saldanha', job: 'hr-analyst', unit: 'people', site: 'sao-paulo', start: { years: -4, months: -6 } }),
  relationship('payroll-analyst', {
    person: 'larissa-dias', job: 'payroll-analyst', unit: 'people', site: 'sao-paulo', start: { years: -3, months: -9 },
    costAllocation: [{ costCentre: 'cost-centre:administration', share: '0.6' }, { costCentre: 'cost-centre:manaus-production', share: '0.4' }],
  }),
  // The payroll approver: approves the runs the payroll analyst prepares, and prepares none
  relationship('people-payroll-coordinator', { person: 'renata-viana', job: 'coordinator', unit: 'people', site: 'sao-paulo', start: { years: -6, months: -4 } }),
  relationship('people-assistant', { person: 'thiago-campos', job: 'administrative-assistant', unit: 'people', site: 'sao-paulo', start: { years: -2, months: -1 }, end: { days: 12 }, endReason: 'resignation' }),
  relationship('people-intern', { person: 'mariana-carvalho', kind: 'intern', job: 'administrative-assistant', unit: 'people', site: 'sao-paulo', start: { months: -7 }, end: { months: 5 }, endReason: 'end_of_term', externalParty: 'instituto-aramiri', schedule: 'flexible' }),

  // Finance
  relationship('finance-manager', { person: 'eduardo-ribas', job: 'manager', unit: 'finance', site: 'sao-paulo', start: { years: -9, months: -8 } }),
  relationship('finance-manager-officer', { person: 'eduardo-ribas', legalEntity: 'logistica', kind: 'officer', job: 'director', unit: 'logistics', site: 'curitiba', start: { years: -5, months: -2 }, manager: 'operations-director', workEmailLocalPart: 'eduardo.ribas.logistica', costAllocation: [{ costCentre: 'cost-centre:logistics', share: '1' }], schedule: 'flexible' }),
  relationship('accountant', { person: 'simone-guimaraes', job: 'accountant', unit: 'finance', site: 'sao-paulo', start: { years: -5, months: -10 } }),
  relationship('finance-assistant', { person: 'gustavo-siqueira', job: 'administrative-assistant', unit: 'finance', site: 'sao-paulo', start: { years: -1, months: -4 } }),
  relationship('transfer-before-transfer', { person: 'marcia-toledo', job: 'administrative-assistant', unit: 'logistics', site: 'curitiba', start: { years: -6, months: -3 }, end: { years: -1, days: -1 }, endReason: 'group_transfer', workEmailLocalPart: 'marcia.toledo.logistica' }),
  relationship('transferred-accountant', { person: 'marcia-toledo', job: 'accountant', unit: 'finance', site: 'sao-paulo', start: { years: -1 }, transferredFrom: 'transfer-before-transfer', recognisedServiceFrom: { years: -6, months: -3 } }),

  // Technology
  relationship('technology-manager', { person: 'fernanda-coutinho', job: 'manager', unit: 'technology', site: 'sao-paulo', start: { years: -5, months: -1 } }),
  relationship('developer', { person: 'lucas-ferraz', job: 'software-developer', unit: 'technology', site: 'sao-paulo', start: { years: -3, months: -2 }, schedule: 'flexible' }),
  relationship('developer-social-name', { person: 'rafaela-lins', job: 'software-developer', unit: 'technology', site: 'sao-paulo', start: { years: -2, months: -7 }, schedule: 'flexible' }),
  relationship('developer-moving-to-manaus', { person: 'jonas-melo', job: 'software-developer', unit: 'technology', site: 'sao-paulo', start: { years: -2, months: -11 } }),
  relationship('contractor-developer', { person: 'diego-neves', kind: 'contractor', job: 'software-developer', unit: 'technology', site: 'remote', start: { years: -1, months: -8 }, externalParty: 'neves-codavel', contractCoordinator: 'technology-manager', schedule: 'flexible' }),
  relationship('pre-hire-developer', { person: 'isabela-vieira', job: 'software-developer', unit: 'technology', site: 'remote', start: { days: 3 }, schedule: 'flexible' }),

  // Sales and Marketing
  relationship('sales-manager', { person: 'renato-paiva', job: 'manager', unit: 'sales', site: 'sao-paulo', start: { years: -6, months: -9 }, costAllocation: commercial }),
  relationship('sales-representative', { person: 'aline-moraes', job: 'sales-representative', unit: 'sales', site: 'sao-paulo', start: { years: -4, months: -1 }, costAllocation: commercial }),
  relationship('sales-representative-2', { person: 'felipe-brandao', job: 'sales-representative', unit: 'sales', site: 'sao-paulo', start: { years: -1, months: -10 }, costAllocation: commercial }),
  relationship('sales-representative-restricted', { person: 'juliana-nascimento', job: 'sales-representative', unit: 'sales', site: 'sao-paulo', start: { years: -3, months: -5 }, costAllocation: commercial }),
  relationship('terminated-sales-representative', { person: 'vinicius-pires', job: 'sales-representative', unit: 'sales', site: 'sao-paulo', start: { years: -3, months: -2 }, end: { months: -5, days: -9 }, endReason: 'dismissal_without_cause', costAllocation: commercial }),
  relationship('marketing-coordinator', { person: 'camila-valadares', job: 'coordinator', unit: 'marketing', site: 'sao-paulo', start: { years: -5, months: -4 }, costAllocation: commercial }),
  relationship('marketing-analyst', { person: 'pedro-sobral', job: 'marketing-analyst', unit: 'marketing', site: 'sao-paulo', start: { years: -3, months: -7 }, costAllocation: commercial }),
  relationship('marketing-analyst-on-leave', { person: 'beatriz-fontes', job: 'marketing-analyst', unit: 'marketing', site: 'sao-paulo', start: { years: -2, months: -3 }, costAllocation: commercial }),

  // Europe Sales, Lisbon (generic pack, euro)
  relationship('europe-manager', { person: 'joana-martins', job: 'manager', unit: 'europe-sales', site: 'lisboa', start: { years: -3, months: -1 } }),
  relationship('europe-representative', { person: 'tiago-almeida', job: 'sales-representative', unit: 'europe-sales', site: 'lisboa', start: { years: -2, months: -8 } }),
  relationship('europe-representative-2', { person: 'amelie-durand', job: 'sales-representative', unit: 'europe-sales', site: 'lisboa', start: { years: -1, months: -6 } }),
  relationship('europe-representative-brazilian', { person: 'luana-correia', job: 'sales-representative', unit: 'europe-sales', site: 'lisboa', start: { months: -11 } }),
  relationship('europe-assistant', { person: 'rui-pinto', job: 'administrative-assistant', unit: 'europe-sales', site: 'lisboa', start: { years: -2, months: -2 } }),

  // Manaus Plant: management and Production
  relationship('plant-manager', { person: 'sergio-bezerra', job: 'manager', unit: 'manaus-plant', site: 'manaus-office', start: { years: -9, months: -6 } }),
  relationship('production-coordinator', { person: 'adriana-cavalcante', job: 'coordinator', unit: 'production', site: 'manaus-plant', start: { years: -6, months: -11 } }),
  relationship('shift-leader-night', { person: 'francisco-uchoa', job: 'production-operator', function: 'shift-leader', unit: 'production', site: 'manaus-plant', start: { years: -8, months: -2 }, schedule: 'night_shift' }),
  relationship('shift-leader-day', { person: 'raimunda-bentes', job: 'production-operator', function: 'shift-leader', unit: 'production', site: 'manaus-plant', start: { years: -7, months: -4 } }),
  relationship('operator', { person: 'josue-tenorio', job: 'production-operator', unit: 'production', site: 'manaus-plant', start: { years: -2, months: -5 } }),
  relationship('operator-2', { person: 'kelly-batalha', job: 'production-operator', unit: 'production', site: 'manaus-plant', start: { years: -4, months: -8 } }),
  relationship('operator-3', { person: 'antonio-farias', job: 'production-operator', unit: 'production', site: 'manaus-plant', start: { years: -10, months: -1 }, schedule: 'night_shift' }),
  relationship('operator-4', { person: 'gleice-pantoja', job: 'production-operator', unit: 'production', site: 'manaus-plant', start: { years: -1, months: -2 } }),
  relationship('operator-rehired-first', { person: 'wellington-marinho', job: 'production-operator', unit: 'production', site: 'manaus-plant', start: { years: -7, months: -6 }, end: { years: -4, months: -1 }, endReason: 'resignation', workEmailLocalPart: 'wellington.marinho.anterior' }),
  relationship('operator-rehired', { person: 'wellington-marinho', job: 'production-operator', unit: 'production', site: 'manaus-plant', start: { years: -2, months: -2 }, schedule: 'night_shift' }),
  relationship('operator-on-sick-leave', { person: 'cleide-arruda', job: 'production-operator', unit: 'production', site: 'manaus-plant', start: { years: -6, months: -3 } }),
  relationship('operator-5', { person: 'elaine-sarmento', job: 'production-operator', unit: 'production', site: 'manaus-plant', start: { years: -3, months: -1 } }),
  relationship('operator-6', { person: 'jefferson-lobo', job: 'production-operator', unit: 'production', site: 'manaus-plant', start: { months: -9 }, schedule: 'night_shift' }),
  relationship('operator-7', { person: 'taynara-picanco', job: 'production-operator', unit: 'production', site: 'manaus-plant', start: { months: -4, days: -10 } }),
  relationship('operator-night', { person: 'edivaldo-facanha', job: 'production-operator', unit: 'production', site: 'manaus-plant', start: { years: -5, months: -5 }, schedule: 'night_shift' }),
  relationship('apprentice', { person: 'kaua-mendonca', job: 'industrial-apprentice', categoryHint: 'apprentice', unit: 'production', site: 'manaus-plant', start: { months: -8 }, end: { months: 16 }, endReason: 'end_of_term', externalParty: 'centro-brivale' }),

  // Manaus Plant: Maintenance (head on leave, acting manager) and Quality (vacant headship)
  relationship('maintenance-coordinator', { person: 'helio-monteverde', job: 'coordinator', unit: 'maintenance', site: 'manaus-plant', start: { years: -11, months: -2 }, costAllocation: maintenanceCost }),
  relationship('maintenance-technician-acting', { person: 'marcelo-bittencourt', job: 'maintenance-technician', unit: 'maintenance', site: 'manaus-plant', start: { years: -7, months: -9 }, costAllocation: maintenanceCost }),
  relationship('maintenance-technician', { person: 'rosangela-andrade', job: 'maintenance-technician', unit: 'maintenance', site: 'manaus-plant', start: { years: -3, months: -3 }, costAllocation: maintenanceCost, schedule: 'night_shift' }),
  relationship('maintenance-technician-2', { person: 'paulo-damasceno', job: 'maintenance-technician', unit: 'maintenance', site: 'manaus-plant', start: { years: -9, months: -4 }, costAllocation: maintenanceCost }),
  relationship('quality-analyst', { person: 'priscila-maia', job: 'quality-analyst', unit: 'quality', site: 'manaus-plant', start: { years: -4, months: -2 } }),
  relationship('quality-analyst-2', { person: 'leandro-fonseca', job: 'quality-analyst', unit: 'quality', site: 'manaus-plant', start: { years: -5, months: -7 } }),
  relationship('plant-assistant', { person: 'vanessa-lobato', job: 'administrative-assistant', unit: 'manaus-plant', site: 'manaus-office', start: { years: -6, months: -1 } }),

  // External workers of one agency at the plant, coordinated by the plant assistant
  relationship('external-security', { person: 'sebastiao-lago', kind: 'external_worker', job: null, unit: 'manaus-plant', site: 'manaus-plant', start: { years: -2, months: -4 }, externalParty: 'quelinto-servicos', contractCoordinator: 'plant-assistant', schedule: 'night_shift' }),
  relationship('external-cleaning', { person: 'jaqueline-assis', kind: 'external_worker', job: null, unit: 'manaus-plant', site: 'manaus-plant', start: { years: -1, months: -1 }, externalParty: 'quelinto-servicos', contractCoordinator: 'plant-assistant' }),
  relationship('external-cleaning-2', { person: 'ronivaldo-guerra', kind: 'external_worker', job: null, unit: 'manaus-plant', site: 'manaus-plant', start: { months: -6 }, externalParty: 'quelinto-servicos', contractCoordinator: 'plant-assistant' }),

  // Logistics, Curitiba (second Legal Entity)
  relationship('logistics-manager', { person: 'ricardo-kowalski', job: 'manager', unit: 'logistics', site: 'curitiba', start: { years: -8, months: -9 } }),
  relationship('forklift-operator', { person: 'anderson-wolff', job: 'forklift-operator', unit: 'logistics', site: 'curitiba', start: { years: -4, months: -4 }, schedule: 'day_shift' }),
  relationship('forklift-operator-2', { person: 'daniela-hoffmann', job: 'forklift-operator', unit: 'logistics', site: 'curitiba', start: { years: -2, months: -6 }, schedule: 'day_shift' }),
  relationship('logistics-assistant', { person: 'cristiano-rech', job: 'administrative-assistant', unit: 'logistics', site: 'curitiba', start: { years: -1, months: -1 } }),

  // The newcomers, after everyone else so that the shares built on the first relationships of a
  // kind keep their people. The developer starting in three days is `pre-hire-developer`, above.
  // Unconfirmed hires still in preparation are drafts.
  relationship('pre-hire-operator', { person: 'anselmo-valente', job: 'production-operator', unit: 'production', site: 'manaus-plant', start: { days: 9 }, draft: true }),
  relationship('pre-hire-analyst', { person: 'ines-vilar', job: 'marketing-analyst', unit: 'europe-sales', site: 'lisboa', start: { days: 35 }, draft: true }),
  relationship('pre-hire-intern', { person: 'leticia-camargo', kind: 'intern', job: 'administrative-assistant', unit: 'finance', site: 'sao-paulo', start: { days: 5 }, end: { months: 6, days: 4 }, endReason: 'end_of_term', externalParty: 'instituto-aramiri', schedule: 'flexible' }),
  // A 45 + 45 day trial contract in its first period, which ends on day 45 (nine days after the anchor)
  relationship('recent-hire-on-trial', { person: 'murilo-reinaldo', job: 'production-operator', unit: 'production', site: 'manaus-plant', start: { days: -35 }, end: { days: 9 }, endReason: 'end_of_term', contractHint: 'trial' }),
  relationship('curitiba-forklift-operator', { person: 'gilberto-moser', job: 'forklift-operator', unit: 'logistics', site: 'curitiba', start: { years: -2, months: -9 }, schedule: 'day_shift' }),
] as const satisfies readonly StoryRelationship[];

const relationshipKey = (slug: string) => `relationship:${slug}`;

// ---------------------------------------------------------------------------------------------
// The story

export const story: Story = {
  ...structure,
  persons,
  relationships,

  absences: [
    { key: 'absence:beatriz-maternity', relationship: relationshipKey('marketing-analyst-on-leave'), kind: 'maternity_leave', from: { days: -40 }, to: { days: 79 } },
    { key: 'absence:cleide-sick', relationship: relationshipKey('operator-on-sick-leave'), kind: 'sick_leave', from: { days: -10 }, to: { days: 20 } },
    { key: 'absence:helio-sick', relationship: relationshipKey('maintenance-coordinator'), kind: 'sick_leave', from: { days: -25 }, to: { days: 35 } },
  ],

  actingAppointments: [
    { key: 'acting:maintenance', unit: 'unit:maintenance', relationship: relationshipKey('maintenance-technician-acting'), from: { days: -25 }, to: { days: 35 } },
  ],

  movements: [
    {
      key: 'movement:jonas-transfer-to-manaus',
      relationship: relationshipKey('developer-moving-to-manaus'),
      type: 'transfer',
      reasonClass: 'lateral',
      effective: { days: 30 },
      state: 'applied',
      approver: null,
      to: { establishment: 'establishment:manaus', workLocation: 'work-location:manaus-office' },
    },
    {
      key: 'movement:aline-job-change',
      relationship: relationshipKey('sales-representative'),
      type: 'job_change',
      reasonClass: 'promotion',
      effective: { days: 15 },
      state: 'pending',
      approver: relationshipKey('sales-manager'),
      to: { job: 'job:coordinator' },
    },
    {
      key: 'movement:camila-promotion',
      relationship: relationshipKey('marketing-coordinator'),
      type: 'promotion',
      reasonClass: 'promotion',
      effective: { years: -1, months: -2 },
      state: 'applied',
      approver: null,
      to: { job: 'job:coordinator' },
    },
  ],

  dottedLines: [
    { key: 'dotted-line:europe-to-commercial', relationship: relationshipKey('europe-manager'), to: relationshipKey('commercial-director') },
  ],

  personas: [
    { key: 'administrator', relationship: relationshipKey('people-manager') },
    { key: 'hr_generalist', relationship: relationshipKey('hr-analyst') },
    { key: 'payroll_analyst', relationship: relationshipKey('payroll-analyst') },
    { key: 'payroll_approver', relationship: relationshipKey('people-payroll-coordinator') },
    { key: 'manager', relationship: relationshipKey('production-coordinator') },
    { key: 'employee', relationship: relationshipKey('operator') },
  ],

  // The contact of the accounting office that processes the payroll: a Host User of the
  // Organization who is nobody in it, so the directory shows them nobody.
  unlinkedPersonas: [
    { key: 'processor', name: 'Lívia Mattos', email: 'livia.mattos@contabil-aroeira.example', organisation: 'Contábil Aroeira' },
  ],

  cases: {
    twoRelationships: [relationshipKey('finance-manager'), relationshipKey('finance-manager-officer')],
    socialName: 'person:rafaela-lins',
    rehire: [relationshipKey('operator-rehired-first'), relationshipKey('operator-rehired')],
    groupTransfer: [relationshipKey('transfer-before-transfer'), relationshipKey('transferred-accountant')],
    terminated: relationshipKey('terminated-sales-representative'),
    futureTermination: relationshipKey('people-assistant'),
    preHire: relationshipKey('pre-hire-developer'),
    candidate: 'person:otavio-barreto',
    pendingJobChange: 'movement:aline-job-change',
    futureTransferToManaus: 'movement:jonas-transfer-to-manaus',
    intern: relationshipKey('people-intern'),
    apprentice: relationshipKey('apprentice'),
    contractorWithClassificationReview: relationshipKey('contractor-developer'),
    externalWorkers: [relationshipKey('external-security'), relationshipKey('external-cleaning'), relationshipKey('external-cleaning-2')],
    contractCoordinator: relationshipKey('plant-assistant'),
    quotaEligibility: relationshipKey('accountant'),
    parentWithDependants: relationshipKey('marketing-analyst'),
    sharedChildParents: [relationshipKey('quality-analyst'), relationshipKey('quality-analyst-2')],
    addressChangeSubmitted: relationshipKey('forklift-operator-2'),
    residencePermitExpiring: relationshipKey('europe-representative-brazilian'),
    visibilityRestriction: relationshipKey('sales-representative-restricted'),
    mergeCandidates: ['person:kelly-batalha', 'person:kelly-batalha-duplicate'],
    costSplit: relationshipKey('payroll-analyst'),
    onLeave: [relationshipKey('marketing-analyst-on-leave'), relationshipKey('operator-on-sick-leave'), relationshipKey('maintenance-coordinator')],
    vacantHeadship: 'unit:quality',
    actingManager: 'acting:maintenance',
    nightWorker: relationshipKey('operator-night'),
    preHireOperator: relationshipKey('pre-hire-operator'),
    preHireAnalyst: relationshipKey('pre-hire-analyst'),
    preHireIntern: relationshipKey('pre-hire-intern'),
    recentHireOnTrial: relationshipKey('recent-hire-on-trial'),
    undisclosedDismissal: relationshipKey('curitiba-forklift-operator'),
  },
};
