/**
 * The `access` kernel module's facts in the shared demo story. The personas of the cast become
 * fictional Host Users (`demo-persona:<key>`), each linked to their Person, with Grants from the
 * default profiles through the module's own audited paths:
 *
 * - administrator: the administrator profile over every Legal Entity (with its justification);
 * - HR generalist: the HR generalist profile over the industrial Legal Entity;
 * - payroll analyst: the payroll analyst profile over both Brazilian Legal Entities, and a temporary
 *   HR generalist Grant over the Lisbon company for the next month;
 * - payroll approver: the payroll approver profile (shipped by the `payroll` area) over both
 *   Brazilian Legal Entities, so that she decides the runs and classifications the analyst
 *   prepares;
 * - manager: no Grant at all; the reporting-line rule gives their team;
 * - employee: a recruiter Grant that was ended (a past hiring campaign).
 *
 * The personas linked to no Person (the external processor's contact) become Host Users with no
 * link and no Grant: whoever acts as them sees no Person at all.
 *
 * For the Settings pages: three profiles of the group's own, one of them with inconsistent picks (a
 * change of the organisation without reading it, compensation read without its Data Class), one for
 * the Lisbon HR support and one retired after an audit; and two dozen more fictional Host Users
 * (`demo-user:<key>`, linked to no Person) holding about thirty Grants across every state (in
 * force, scheduled, expired, ended), kind and population (every Legal Entity, one, two), so the
 * Grants list has something to search, filter and page. Their dates are counted from today, so each
 * Grant is in the state it was written for.
 *
 * A developer signed in to the demo takes a persona with the persona switcher. Read by
 * `server/demo/seeds.ts`; never in the production bundle.
 */
import type { DemoSeed, DemoStory } from '../../demo';
import type { DataClass } from '../../db/schema/columns';
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import { LocalDate } from '../time';
import { recordSeenUser } from './context';
import { closeGrant, insertGrant, periodOf } from './grants';
import { accessToday } from './kinds';
import { insertLink } from './links';
import { PERSONA_USER_PREFIX } from './persona';
import { DEFAULT_PROFILES } from './domain/profiles';
import { currentVersion, insertCustomProfile, insertDefaultProfile, profileByKey, writeRetirement } from './profiles';

interface PersonaGrant {
  readonly profile: string;
  readonly legalEntities: readonly string[] | null;
  readonly from: LocalDateOffset;
  readonly until?: LocalDateOffset;
  readonly justification?: string;
  readonly reason: string;
  readonly endedBecause?: string;
}

type LocalDateOffset = Parameters<DemoStory['date']>[0];

const GRANTS: Readonly<Record<string, readonly PersonaGrant[]>> = {
  administrator: [{
    profile: 'administrator',
    legalEntities: null,
    from: { years: -2 },
    justification: 'Conduz a operação de pessoas de todo o grupo.',
    reason: 'Responsável pela operação de pessoas',
  }, {
    profile: 'hr_generalist',
    legalEntities: ['legal-entity:taruvel-industria'],
    from: { months: -1 },
    reason: 'Cobre a fila da Central de RH da Taruvel Indústria',
  }],
  hr_generalist: [{
    profile: 'hr_generalist',
    legalEntities: ['legal-entity:taruvel-industria'],
    from: { years: -1 },
    reason: 'Generalista de RH da empresa industrial',
  }],
  payroll_analyst: [
    {
      profile: 'payroll_analyst',
      legalEntities: ['legal-entity:taruvel-industria', 'legal-entity:taruvel-logistica'],
      from: { years: -1 },
      justification: 'Uma única equipe de folha atende as duas empresas brasileiras.',
      reason: 'Analista de folha das empresas brasileiras',
    },
    {
      profile: 'hr_generalist',
      legalEntities: ['legal-entity:taruvel-europa'],
      from: { days: -7 },
      until: { days: 30 },
      reason: 'Substitui o contacto de RH de Lisboa durante a licença dela',
    },
  ],
  payroll_approver: [{
    profile: 'payroll.payroll_approver',
    legalEntities: ['legal-entity:taruvel-industria', 'legal-entity:taruvel-logistica'],
    from: { years: -1 },
    justification: 'Aprova a folha das duas empresas brasileiras, que a analista prepara.',
    reason: 'Aprovadora da folha das empresas brasileiras',
  }],
  manager: [],
  employee: [{
    profile: 'recruiter',
    legalEntities: ['legal-entity:taruvel-industria'],
    from: { months: -6 },
    until: { months: 6 },
    reason: 'Ajuda nas entrevistas da expansão da fábrica',
    endedBecause: 'A campanha de contratação terminou',
  }],
};

/** The prefix of the demo's other fictional Host Users, linked to no Person. */
export const DEMO_USER_PREFIX = 'demo-user:';

interface CustomProfile {
  readonly name: string;
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly dataClasses: readonly DataClass[];
  /** Retired once its Grants are over. */
  readonly retired?: boolean;
}

/** The group's own profiles, by a key this file uses. */
const CUSTOM_PROFILES: Readonly<Record<string, CustomProfile>> = {
  benefits: {
    name: 'Analista de benefícios',
    description: 'Acompanha a elegibilidade e as adesões aos benefícios nas empresas brasileiras.',
    // Inconsistent on purpose: it changes the organisation without reading it, and reads compensation without its Data Class.
    capabilities: ['huvela.people.view', 'huvela.org.manage', 'huvela.compensation.read'],
    dataClasses: ['directory', 'employment'],
  },
  lisbon: {
    name: 'Apoio de RH Lisboa',
    description: 'Apoio à equipa de recursos humanos de Lisboa nos registos e na estrutura.',
    capabilities: ['huvela.people.view', 'huvela.people.manage', 'huvela.org.view'],
    dataClasses: ['directory', 'employment', 'personal_identity'],
  },
  audit: {
    name: 'Auditoria interna',
    description: 'Leitura dos cadastros para a auditoria interna do último exercício.',
    capabilities: ['huvela.people.view', 'huvela.people.export'],
    dataClasses: ['directory', 'employment'],
    retired: true,
  },
};

/** The other Host Users: a name and a fictional e-mail. */
const USERS: Readonly<Record<string, string>> = {
  'renata-albuquerque': 'Renata Albuquerque',
  'thiago-moreira': 'Thiago Moreira',
  'camila-ventura': 'Camila Ventura',
  'diego-santana': 'Diego Santana',
  'juliana-paixao': 'Juliana Paixão',
  'marcelo-arruda': 'Marcelo Arruda',
  'patricia-lemos': 'Patrícia Lemos',
  'rafael-quintana': 'Rafael Quintana',
  'beatriz-falcao': 'Beatriz Falcão',
  'gustavo-teles': 'Gustavo Teles',
  'larissa-campos': 'Larissa Campos',
  'eduardo-pires': 'Eduardo Pires',
  'fernanda-rios': 'Fernanda Rios',
  'vinicius-tavares': 'Vinícius Tavares',
  'aline-bastos': 'Aline Bastos',
  'rodrigo-sena': 'Rodrigo Sena',
  'priscila-moura': 'Priscila Moura',
  'leandro-viana': 'Leandro Viana',
  'tatiana-borges': 'Tatiana Borges',
  'caio-rezende': 'Caio Rezende',
  'ines-carvalhal': 'Inês Carvalhal',
  'joao-figueira': 'João Figueira',
  'marta-seixas': 'Marta Seixas',
  'nuno-valente': 'Nuno Valente',
};

const INDUSTRIA = 'legal-entity:taruvel-industria';
const LOGISTICA = 'legal-entity:taruvel-logistica';
const EUROPA = 'legal-entity:taruvel-europa';

interface UserGrant {
  readonly user: string;
  /** A default profile's key, or `custom:<key>` of `CUSTOM_PROFILES`. */
  readonly profile: string;
  readonly legalEntities: readonly string[] | null;
  /** Days from today. */
  readonly from: number;
  readonly until?: number;
  readonly justification?: string;
  readonly reason: string;
  readonly endedBecause?: string;
}

const BOTH_BR = 'Uma única equipe atende as duas empresas brasileiras.';
const GROUP = 'Atende todas as empresas do grupo.';

/** About thirty Grants of the other users, in every state. */
const USER_GRANTS: readonly UserGrant[] = [
  { user: 'renata-albuquerque', profile: 'hr_generalist', legalEntities: [INDUSTRIA], from: -400, reason: 'Generalista de RH da fábrica de Manaus' },
  { user: 'thiago-moreira', profile: 'hr_generalist', legalEntities: [LOGISTICA], from: -300, reason: 'Generalista de RH da logística' },
  { user: 'camila-ventura', profile: 'payroll_analyst', legalEntities: [INDUSTRIA, LOGISTICA], from: -500, justification: BOTH_BR, reason: 'Analista de folha das empresas brasileiras' },
  { user: 'diego-santana', profile: 'payroll_analyst', legalEntities: [LOGISTICA], from: -200, reason: 'Analista de folha da logística' },
  { user: 'juliana-paixao', profile: 'recruiter', legalEntities: [INDUSTRIA], from: -120, reason: 'Recrutadora das vagas da fábrica' },
  { user: 'marcelo-arruda', profile: 'recruiter', legalEntities: [INDUSTRIA, LOGISTICA], from: -90, until: 90, justification: BOTH_BR, reason: 'Campanha de contratação do segundo semestre' },
  { user: 'patricia-lemos', profile: 'privacy_officer', legalEntities: null, from: -700, justification: GROUP, reason: 'Encarregada de dados do grupo' },
  { user: 'rafael-quintana', profile: 'health_professional', legalEntities: [INDUSTRIA], from: -365, reason: 'Médico do trabalho da fábrica' },
  { user: 'beatriz-falcao', profile: 'health_professional', legalEntities: [LOGISTICA], from: -150, reason: 'Enfermeira do trabalho da logística' },
  { user: 'gustavo-teles', profile: 'custom:benefits', legalEntities: [INDUSTRIA, LOGISTICA], from: -60, justification: BOTH_BR, reason: 'Revisão anual dos benefícios' },
  { user: 'larissa-campos', profile: 'custom:benefits', legalEntities: [INDUSTRIA], from: -30, reason: 'Apoio às adesões ao plano de saúde' },
  { user: 'eduardo-pires', profile: 'hr_generalist', legalEntities: [INDUSTRIA], from: 14, reason: 'Assume o RH do turno da noite no próximo mês' },
  { user: 'fernanda-rios', profile: 'payroll_analyst', legalEntities: [INDUSTRIA], from: 7, until: 97, reason: 'Cobre as férias da analista de folha' },
  { user: 'vinicius-tavares', profile: 'recruiter', legalEntities: [LOGISTICA], from: 21, reason: 'Recrutamento do novo centro de distribuição' },
  { user: 'aline-bastos', profile: 'hr_generalist', legalEntities: [LOGISTICA], from: -400, until: -40, reason: 'Substituição durante a licença-maternidade' },
  { user: 'rodrigo-sena', profile: 'payroll_analyst', legalEntities: [INDUSTRIA], from: -250, until: -60, reason: 'Projeto de revisão dos encargos' },
  { user: 'priscila-moura', profile: 'recruiter', legalEntities: [INDUSTRIA], from: -300, until: -100, reason: 'Contratação de temporários de fim de ano' },
  { user: 'leandro-viana', profile: 'custom:audit', legalEntities: null, from: -330, until: -150, justification: 'A auditoria abrange todas as empresas do grupo.', reason: 'Auditoria interna do último exercício' },
  { user: 'tatiana-borges', profile: 'custom:audit', legalEntities: [INDUSTRIA, LOGISTICA], from: -330, until: -150, justification: BOTH_BR, reason: 'Apoio à auditoria interna' },
  { user: 'caio-rezende', profile: 'hr_generalist', legalEntities: [INDUSTRIA], from: -500, reason: 'Generalista de RH da fábrica', endedBecause: 'Mudou para a área de operações' },
  { user: 'caio-rezende', profile: 'manager', legalEntities: [INDUSTRIA], from: -20, reason: 'Gestor de operações da fábrica' },
  { user: 'diego-santana', profile: 'recruiter', legalEntities: [LOGISTICA], from: -400, reason: 'Apoio ao recrutamento', endedBecause: 'O apoio ao recrutamento terminou' },
  { user: 'juliana-paixao', profile: 'privacy_officer', legalEntities: [INDUSTRIA], from: -200, reason: 'Apoio a pedidos de titulares', endedBecause: 'Os pedidos voltaram para a encarregada' },
  { user: 'ines-carvalhal', profile: 'custom:lisbon', legalEntities: [EUROPA], from: -180, reason: 'Apoio aos registos da equipa de Lisboa' },
  { user: 'joao-figueira', profile: 'payroll_analyst', legalEntities: [EUROPA], from: -240, reason: 'Processamento salarial de Lisboa' },
  { user: 'marta-seixas', profile: 'custom:lisbon', legalEntities: [EUROPA], from: 10, until: 100, reason: 'Substituição durante a licença parental' },
  { user: 'nuno-valente', profile: 'hr_generalist', legalEntities: [EUROPA], from: -600, until: -200, reason: 'Responsável de RH de Lisboa até à reorganização' },
  { user: 'nuno-valente', profile: 'employee', legalEntities: [EUROPA], from: -199, reason: 'Acesso de colaborador' },
  { user: 'patricia-lemos', profile: 'hr_generalist', legalEntities: [INDUSTRIA], from: -45, until: 45, reason: 'Apoio ao inventário de dados pessoais da fábrica' },
  { user: 'thiago-moreira', profile: 'manager', legalEntities: [LOGISTICA], from: -300, reason: 'Gestor da equipe de RH da logística' },
  { user: 'renata-albuquerque', profile: 'custom:benefits', legalEntities: [INDUSTRIA], from: -10, reason: 'Cobre a analista de benefícios', endedBecause: 'A analista de benefícios voltou' },
];

/** The group's own profiles, then the other users and their Grants, then the retirement of the audit profile. */
async function seedSettings(ctx: CommandContext, story: DemoStory): Promise<void> {
  const custom = new Map<string, Id>();
  for (const [key, profile] of Object.entries(CUSTOM_PROFILES)) {
    const made = await insertCustomProfile(ctx, profile.name, {
      capabilities: profile.capabilities,
      dataClasses: profile.dataClasses,
      description: profile.description,
    });
    custom.set(key, made.id);
  }
  for (const [key, name] of Object.entries(USERS)) {
    await recordSeenUser(ctx, { hostUserId: `${DEMO_USER_PREFIX}${key}`, name, email: `${key.replaceAll('-', '.')}@taruvel.example` });
  }
  const today = accessToday(ctx);
  const day = (offset: number) => LocalDate.addDays(today, offset);
  for (const item of USER_GRANTS) {
    const key = item.profile.startsWith('custom:') ? custom.get(item.profile.slice('custom:'.length)) : item.profile;
    const profile = key === undefined ? null : await profileByKey(ctx, key);
    if (!profile) throw new TypeError(`${item.profile} is not an Access Profile of the demo`);
    const grant = await insertGrant(ctx, {
      userId: `${DEMO_USER_PREFIX}${item.user}`,
      profileVersionId: (await currentVersion(ctx, profile)).id,
      kind: item.until === undefined ? 'standard' : 'temporary',
      legalEntityIds: item.legalEntities?.map(key => story.legalEntity(key).id) ?? null,
      unitIds: null,
      justification: item.justification ?? null,
      ...periodOf(ctx, day(item.from), item.until === undefined ? null : day(item.until)),
      reason: item.reason,
    });
    if (item.endedBecause) await closeGrant(ctx, { id: grant.id, reason: item.endedBecause }, { manage: false });
  }
  for (const [key, profile] of Object.entries(CUSTOM_PROFILES)) {
    const id = custom.get(key);
    const row = profile.retired && id !== undefined ? await profileByKey(ctx, id) : null;
    if (row) await writeRetirement(ctx, row);
  }
}

async function personaUser(ctx: CommandContext, story: DemoStory, key: string, personId: Id): Promise<string> {
  const userId = `${PERSONA_USER_PREFIX}${key}`;
  const person = story.persons.find(item => item.id === personId);
  const name = person ? `${(person.socialName ?? person.civilName).given} ${(person.socialName ?? person.civilName).family}` : key;
  await recordSeenUser(ctx, { hostUserId: userId, name, email: null });
  return userId;
}

export const demo: DemoSeed = {
  dependsOn: ['structure'],
  async seed(ctx, story) {
    // The runner inserts the reference defaults first; a run without them registered gets them here.
    for (const profile of DEFAULT_PROFILES) await insertDefaultProfile(ctx, profile);
    for (const persona of story.personas) {
      const userId = await personaUser(ctx, story, persona.key, persona.personId);
      await insertLink(ctx, { userId, personId: persona.personId, reason: 'Persona da demonstração', storyPerson: true });
      for (const item of GRANTS[persona.key] ?? []) {
        const profile = await profileByKey(ctx, item.profile);
        // A profile an area ships (`<module>.<name>`) exists only where that area's reference defaults ran.
        if (!profile && item.profile.includes('.')) continue;
        if (!profile) throw new TypeError(`${item.profile} is not a default Access Profile`);
        const grant = await insertGrant(ctx, {
          userId,
          profileVersionId: (await currentVersion(ctx, profile)).id,
          kind: item.until ? 'temporary' : 'standard',
          legalEntityIds: item.legalEntities?.map(key => story.legalEntity(key).id) ?? null,
          unitIds: null,
          justification: item.justification ?? null,
          ...periodOf(ctx, story.date(item.from), item.until ? story.date(item.until) : null),
          reason: item.reason,
        });
        if (item.endedBecause) await closeGrant(ctx, { id: grant.id, reason: item.endedBecause }, { manage: false });
      }
    }
    for (const persona of story.unlinkedPersonas) {
      await recordSeenUser(ctx, { hostUserId: `${PERSONA_USER_PREFIX}${persona.key}`, name: persona.name, email: persona.email });
    }
    await seedSettings(ctx, story);
  },
};
