/**
 * Operation group `structure`'s part of the `org` area's demo: the six Cost Centres with their
 * entity restrictions, the group's fifteen units spanning the three Legal Entities (Logistics
 * belongs to the Curitiba company, Europe Sales to the Lisbon one), and the seventeen Jobs, the
 * shift leader usable as a Function. All through the entry point with the story's ids, and with
 * some history so that the history views show something:
 *
 * - People was called "Recursos Humanos" until fourteen months before the anchor date;
 * - a reorganization two months after the anchor date creates Process Engineering under the Manaus
 *   Plant and renames Logistics;
 * - the payroll analyst Job was retitled two years ago, the apprentice Job's description was
 *   corrected, and the developer Job's description changes next month.
 *
 * Jobs carry no official code here: the Brazil pack's part adds the CBO from its dataset.
 *
 * Job architecture: family groups Operations, Commercial and Corporate with their families,
 * Technology and Leadership standing alone; levels O1 and O2 (operational) and P1 and P2
 * (professional) on the individual-contributor track, M1 to M3 on management and E1 on executive.
 * Sixteen Jobs carry a family and a level; the shift leader stays a Function. The quality analyst
 * carries a full structured description.
 *
 * Internal visibility: every Job is shown to the group's people except the director and chief
 * executive Jobs, hidden from the founding.
 *
 * Company Values: four fictional values, adopted with the group's founding, and "Excelência
 * operacional", retired a year ago, so that the Catalog page shows a retired value and a reference
 * to it is refused.
 */
import type { DemoStory } from '../../../demo';
import { addCatalogItem, deactivateCatalogItem } from '../../../kernel/catalog';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { defaults } from './defaults';
import { companyValue } from './kinds';
import { applyStructureOperations } from './operations';
import { saveCostCentre } from './cost-centres';
import { saveJobFamily, saveJobLevel } from './job-architecture';
import { saveJob } from './jobs';
import { saveUnit } from './units';

/** The unit types of the story's units (the starter items). */
const TYPES: Readonly<Record<string, string>> = {
  'unit:group': 'company',
  'unit:operations': 'division',
  'unit:commercial': 'division',
  'unit:corporate': 'division',
  'unit:production': 'team',
  'unit:maintenance': 'team',
  'unit:quality': 'team',
};

/** Each unit's default Cost Centre. */
const DEFAULT_CENTRES: Readonly<Record<string, string>> = {
  'unit:group': 'cost-centre:administration',
  'unit:operations': 'cost-centre:administration',
  'unit:manaus-plant': 'cost-centre:manaus-production',
  'unit:production': 'cost-centre:manaus-production',
  'unit:maintenance': 'cost-centre:maintenance',
  'unit:quality': 'cost-centre:manaus-production',
  'unit:logistics': 'cost-centre:logistics',
  'unit:commercial': 'cost-centre:commercial',
  'unit:sales': 'cost-centre:commercial',
  'unit:marketing': 'cost-centre:commercial',
  'unit:europe-sales': 'cost-centre:lisboa',
  'unit:corporate': 'cost-centre:administration',
  'unit:people': 'cost-centre:administration',
  'unit:finance': 'cost-centre:administration',
  'unit:technology': 'cost-centre:administration',
};

/** Units that belong to one Legal Entity only, and the day they opened (the entity's site opening). */
const RESTRICTED: Readonly<Record<string, { legalEntity: string; establishment: string }>> = {
  'unit:logistics': { legalEntity: 'legal-entity:taruvel-logistica', establishment: 'establishment:curitiba' },
  'unit:europe-sales': { legalEntity: 'legal-entity:taruvel-europa', establishment: 'establishment:lisboa' },
};

/** Codes of the story's Jobs. */
const JOB_CODES: Readonly<Record<string, string>> = {
  'job:chief-executive': 'DIR-01',
  'job:director': 'DIR-02',
  'job:manager': 'GER-01',
  'job:coordinator': 'COO-01',
  'job:production-operator': 'OPE-01',
  'job:maintenance-technician': 'TEC-01',
  'job:quality-analyst': 'ANA-01',
  'job:forklift-operator': 'OPE-02',
  'job:sales-representative': 'COM-01',
  'job:marketing-analyst': 'ANA-02',
  'job:hr-analyst': 'ANA-03',
  'job:payroll-analyst': 'ANA-04',
  'job:accountant': 'FIN-01',
  'job:software-developer': 'TI-01',
  'job:administrative-assistant': 'ADM-01',
  'job:industrial-apprentice': 'APR-01',
  'job:shift-leader': 'LID-01',
};

async function seedCostCentres(ctx: CommandContext, story: DemoStory, founded: LocalDate): Promise<void> {
  for (const centre of story.costCentres) {
    await saveCostCentre(ctx, {
      newId: centre.id,
      code: centre.code,
      name: centre.name,
      legalEntityId: centre.legalEntityId,
      activeFrom: founded,
    });
  }
}

async function seedUnits(ctx: CommandContext, story: DemoStory): Promise<void> {
  const founded = story.date({ years: -12, months: -2 });
  const renamedOn = story.date({ years: -1, months: -2 });
  for (const unit of story.units) {
    const restricted = RESTRICTED[unit.key];
    const opened = restricted ? story.establishments.find(place => place.key === restricted.establishment)!.opened : founded;
    const value = {
      parentId: unit.parentId,
      typeCode: TYPES[unit.key] ?? 'department',
      defaultCostCentreId: story.id(DEFAULT_CENTRES[unit.key]!),
      legalEntityId: restricted ? story.id(restricted.legalEntity) : null,
    };
    const created = await saveUnit(ctx, {
      newId: unit.id,
      ...value,
      name: unit.key === 'unit:people' ? 'Recursos Humanos' : unit.name,
      validFrom: opened,
    });
    if (unit.key === 'unit:people') {
      await saveUnit(ctx, { id: unit.id, ...value, name: unit.name, validFrom: renamedOn, reason: 'Nova identidade da área' }, { expectedVersion: created.version });
    }
  }
  const logistics = story.unit('unit:logistics');
  await applyStructureOperations(ctx, {
    effectiveDate: story.date({ months: 2 }),
    reason: 'Reorganização da operação',
    operations: [
      {
        op: 'create',
        newId: story.id('org:unit:process-engineering'),
        name: 'Engenharia de Processos',
        typeCode: 'team',
        parentId: story.unit('unit:manaus-plant').id,
        defaultCostCentreId: story.id('cost-centre:manaus-production'),
      },
      { op: 'rename', unitId: logistics.id, name: 'Logística e Distribuição' },
    ],
  });
}

/** Family groups, then families with their group. */
const FAMILIES: readonly { key: string; code: string; name: string; parent?: string }[] = [
  { key: 'operations', code: 'OPS', name: 'Operações' },
  { key: 'commercial', code: 'COM', name: 'Comercial' },
  { key: 'corporate', code: 'CORP', name: 'Corporativo' },
  { key: 'production', code: 'OPS-PROD', name: 'Produção', parent: 'operations' },
  { key: 'maintenance', code: 'OPS-MAN', name: 'Manutenção', parent: 'operations' },
  { key: 'quality', code: 'OPS-QUA', name: 'Qualidade', parent: 'operations' },
  { key: 'logistics', code: 'OPS-LOG', name: 'Logística', parent: 'operations' },
  { key: 'sales', code: 'COM-VEN', name: 'Vendas', parent: 'commercial' },
  { key: 'marketing', code: 'COM-MKT', name: 'Marketing', parent: 'commercial' },
  { key: 'people', code: 'CORP-PES', name: 'Gente', parent: 'corporate' },
  { key: 'finance', code: 'CORP-FIN', name: 'Finanças', parent: 'corporate' },
  { key: 'administration', code: 'CORP-ADM', name: 'Administração', parent: 'corporate' },
  { key: 'technology', code: 'TEC', name: 'Tecnologia' },
  { key: 'leadership', code: 'LID', name: 'Liderança' },
];

const LEVELS: readonly { code: string; name: string; track: 'individual_contributor' | 'management' | 'executive'; rank: number; comparable: number; scope: string }[] = [
  { code: 'O1', name: 'Operacional I', track: 'individual_contributor', rank: 1, comparable: 1, scope: 'Executa rotinas definidas com supervisão próxima.' },
  { code: 'O2', name: 'Operacional II', track: 'individual_contributor', rank: 2, comparable: 2, scope: 'Executa rotinas técnicas com autonomia e orienta colegas.' },
  { code: 'P1', name: 'Profissional I', track: 'individual_contributor', rank: 3, comparable: 3, scope: 'Analisa e resolve problemas da sua área com autonomia.' },
  { code: 'P2', name: 'Profissional II', track: 'individual_contributor', rank: 4, comparable: 4, scope: 'Referência técnica; conduz projetos da área.' },
  { code: 'M1', name: 'Coordenação', track: 'management', rank: 1, comparable: 4, scope: 'Coordena uma equipe e a rotina de uma área.' },
  { code: 'M2', name: 'Gerência', track: 'management', rank: 2, comparable: 5, scope: 'Responde por uma área, seu orçamento e suas equipes.' },
  { code: 'M3', name: 'Diretoria', track: 'management', rank: 3, comparable: 6, scope: 'Responde por uma divisão e sua estratégia.' },
  { code: 'E1', name: 'Executivo', track: 'executive', rank: 1, comparable: 7, scope: 'Responde pelo grupo.' },
];

/** The family and level of each story Job; the shift leader stays a Function without either. */
const JOB_ARCHITECTURE: Readonly<Record<string, { family: string; level: string }>> = {
  'job:industrial-apprentice': { family: 'production', level: 'O1' },
  'job:production-operator': { family: 'production', level: 'O1' },
  'job:forklift-operator': { family: 'logistics', level: 'O1' },
  'job:maintenance-technician': { family: 'maintenance', level: 'O2' },
  'job:administrative-assistant': { family: 'administration', level: 'O2' },
  'job:quality-analyst': { family: 'quality', level: 'P1' },
  'job:marketing-analyst': { family: 'marketing', level: 'P1' },
  'job:hr-analyst': { family: 'people', level: 'P1' },
  'job:payroll-analyst': { family: 'people', level: 'P1' },
  'job:sales-representative': { family: 'sales', level: 'P1' },
  'job:accountant': { family: 'finance', level: 'P2' },
  'job:software-developer': { family: 'technology', level: 'P2' },
  'job:coordinator': { family: 'leadership', level: 'M1' },
  'job:manager': { family: 'leadership', level: 'M2' },
  'job:director': { family: 'leadership', level: 'M3' },
  'job:chief-executive': { family: 'leadership', level: 'E1' },
};

/** The Jobs the group does not show to its people in the career catalogue. */
const HIDDEN_JOBS: ReadonlySet<string> = new Set(['job:director', 'job:chief-executive']);

async function seedArchitecture(ctx: CommandContext, story: DemoStory, founded: LocalDate): Promise<void> {
  for (const family of FAMILIES) {
    await saveJobFamily(ctx, {
      newId: story.id(`org:job-family:${family.key}`),
      code: family.code,
      name: family.name,
      parentId: family.parent ? story.id(`org:job-family:${family.parent}`) : null,
      activeFrom: founded,
    });
  }
  for (const level of LEVELS) {
    await saveJobLevel(ctx, {
      newId: story.id(`org:job-level:${level.code}`),
      code: level.code,
      name: level.name,
      track: level.track,
      rankInTrack: level.rank,
      comparableRank: level.comparable,
      scopeText: level.scope,
      activeFrom: founded,
    });
  }
}

/** The quality analyst's structured description, the one shown in full. */
const QUALITY_ANALYST_DESCRIPTION = {
  summary: 'Garante que os produtos da fábrica de Manaus atendam às especificações e às normas aplicáveis.',
  responsibilities: [
    'Planejar e executar inspeções de recebimento, processo e produto acabado.',
    'Analisar não conformidades e conduzir ações corretivas com a produção.',
    'Manter indicadores de qualidade e apresentá-los mensalmente.',
    'Apoiar auditorias internas e de clientes.',
  ],
  requirements: {
    education: { code: 'bachelor', strength: 'required' as const },
    experienceMonths: { months: 24, strength: 'preferred' as const },
    certifications: [{ name: 'Auditor interno ISO 9001', level: null, strength: 'preferred' as const }],
    licences: [],
    languages: [{ name: 'Inglês', level: 'Intermediário', strength: 'preferred' as const }],
  },
  workingConditions: 'Trabalho no chão de fábrica com uso de EPI; turno administrativo.',
};

/** The story's Company Values, written by the group in Brazilian Portuguese, with translations. */
const COMPANY_VALUES = [
  { code: 'seguranca', labels: { 'pt-br': 'Segurança em primeiro lugar', 'en': 'Safety first', 'es': 'La seguridad primero' } },
  { code: 'juntos', labels: { 'pt-br': 'Fazer juntos', 'en': 'Do it together', 'es': 'Hacerlo juntos' } },
  { code: 'resultado', labels: { 'pt-br': 'Dono do resultado', 'en': 'Own the result', 'es': 'Dueños del resultado' } },
  { code: 'aprender', labels: { 'pt-br': 'Aprender sempre', 'en': 'Keep learning', 'es': 'Aprender siempre' } },
] as const;

async function seedCompanyValues(ctx: CommandContext, story: DemoStory): Promise<void> {
  const adopted = story.date({ years: -12, months: -2 });
  for (const value of COMPANY_VALUES) await addCatalogItem(ctx, { kind: companyValue.key, code: value.code, labels: value.labels, activeFrom: adopted });
  const retired = await addCatalogItem(ctx, {
    kind: companyValue.key,
    code: 'excelencia',
    labels: { 'pt-br': 'Excelência operacional', 'en': 'Operational excellence', 'es': 'Excelencia operacional' },
    activeFrom: adopted,
  });
  await deactivateCatalogItem(ctx, { id: retired.id!, from: story.date({ years: -1 }) });
}

async function seedJobs(ctx: CommandContext, story: DemoStory): Promise<void> {
  const founded = story.date({ years: -12, months: -2 });
  await seedArchitecture(ctx, story, founded);
  const versions = new Map<Id, number>();
  for (const job of story.jobs) {
    const architecture = JOB_ARCHITECTURE[job.key];
    const saved = await saveJob(ctx, {
      newId: job.id,
      code: JOB_CODES[job.key] ?? job.key.slice(4).toUpperCase(),
      title: job.key === 'job:payroll-analyst' ? 'Analista de Folha de Pagamento' : job.title,
      description: job.key === 'job:industrial-apprentice' ? 'Aprendizagem industrial em produção.' : null,
      usableAsFunction: job.usableAsFunction,
      familyId: architecture ? story.id(`org:job-family:${architecture.family}`) : null,
      levelId: architecture ? story.id(`org:job-level:${architecture.level}`) : null,
      ...(job.key === 'job:quality-analyst' ? QUALITY_ANALYST_DESCRIPTION : {}),
      internallyVisible: !HIDDEN_JOBS.has(job.key),
      validFrom: founded,
    });
    versions.set(job.id, saved.version);
  }
  const payroll = story.job('job:payroll-analyst');
  await saveJob(ctx, {
    id: payroll.id,
    code: JOB_CODES[payroll.key]!,
    title: payroll.title,
    description: 'Folha de pagamento, encargos e obrigações do departamento pessoal.',
    usableAsFunction: false,
    validFrom: story.date({ years: -2 }),
    reason: 'Cargo passou a cobrir todo o departamento pessoal',
  }, { expectedVersion: versions.get(payroll.id)! });
  const apprentice = story.job('job:industrial-apprentice');
  await saveJob(ctx, {
    id: apprentice.id,
    code: JOB_CODES[apprentice.key]!,
    title: apprentice.title,
    description: 'Aprendizagem industrial em produção, com formação teórica em entidade formadora.',
    usableAsFunction: false,
    validFrom: founded,
    kind: 'correction',
    reason: 'Descrição incompleta no cadastro',
  }, { expectedVersion: versions.get(apprentice.id)! });
  const developer = story.job('job:software-developer');
  await saveJob(ctx, {
    id: developer.id,
    code: JOB_CODES[developer.key]!,
    title: developer.title,
    description: 'Desenvolvimento e operação dos sistemas internos, com plantão rotativo.',
    usableAsFunction: false,
    validFrom: story.date({ months: 1 }),
    reason: 'Plantão rotativo a partir do próximo mês',
  }, { expectedVersion: versions.get(developer.id)! });
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    // The unit types are reference defaults, already there wherever the defaults ran; inserting
    // them here (each leaves a code the Organization holds alone) keeps the story self-contained.
    for (const item of defaults.items) await item.insert(ctx, { previousVersion: null });
    await seedCostCentres(ctx, story, story.date({ years: -12, months: -2 }));
    await seedUnits(ctx, story);
    await seedJobs(ctx, story);
    await seedCompanyValues(ctx, story);
  },
};
