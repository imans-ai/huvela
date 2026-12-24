/**
 * The `competencies` area's share of the Grupo Taruvel story, written through the entry point with
 * deterministic ids:
 *
 * - Two scale families: "Proficiência" with five anchored levels in two versions (the second
 *   declared comparable with the first, so trends join them) and "Expectativa" with three relative
 *   levels for the values.
 * - Fourteen competencies: four values on the expectation scale, three of them citing the story's
 *   Company Values (`org`) and "Respeito" citing none, so the library shows the warning; six
 *   behavioural and technical ones with CHA kinds and Behaviours; four leadership ones. "Resolução
 *   de problemas" has two versions (a reworded description), so a closed review shows the old
 *   wording.
 * - Profiles by organisation, leadership, two Job Families (Produção, Manutenção), the Job Level
 *   Profissional I, family × level for Qualidade at Profissional I, and two Jobs (production
 *   operator, software developer), so the overrides show on the profiles page; a future-dated change
 *   of the leadership profile.
 * - Assessed levels for about half of the employees, from the previous year's review results, and
 *   for a dozen of them from the cycle two years earlier on the first scale version; one result
 *   amended (a second source version supersedes one level). The source ids are the ones the
 *   `performance` demo uses for those reviews (`performance:review:<cycle>:<relationship key>`).
 *   Levels are spread evenly and are never low for the personas, the people on leave or the person
 *   with restricted visibility.
 *
 * Copy a customer would type is in Brazilian Portuguese, with English for the Lisbon entity.
 */
import type { DemoSeed, DemoStory } from '../../demo';
import type { CommandContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { people } from '../../kernel/people-port';
import { LocalDate } from '../../kernel/time';
import { recordAssessments } from './assessments';
import { groupStarterItems } from './kinds';
import { saveCompetency } from './library';
import { demo as observations } from './observations/demo';
import { resolveProfile, saveProfileRows } from './profiles';
import { publishScale } from './scales';
import type { CompetencyKind, LocalizedText } from './schema';

const text = (ptBr: string, en: string): LocalizedText => ({ 'pt-br': ptBr, en });

const PROFICIENCY_LEVELS = [
  { name: text('Iniciante', 'Beginner'), anchor: text('Aplica com orientação próxima e ainda precisa de exemplos.', 'Applies it with close guidance and still needs examples.') },
  { name: text('Em desenvolvimento', 'Developing'), anchor: text('Aplica em situações conhecidas, pedindo apoio nas novas.', 'Applies it in familiar situations and asks for support in new ones.') },
  { name: text('Proficiente', 'Proficient'), anchor: text('Aplica com autonomia na rotina e resolve as exceções comuns.', 'Applies it independently and handles common exceptions.') },
  { name: text('Avançado', 'Advanced'), anchor: text('Aplica em situações complexas e orienta colegas.', 'Applies it in complex situations and guides colleagues.') },
  { name: text('Referência', 'Expert'), anchor: text('É referência na empresa e melhora a forma como o time trabalha.', 'Is a reference across the company and improves how the team works.') },
];

const PROFICIENCY_LEVELS_V1 = PROFICIENCY_LEVELS.map((level, index) => ({
  ...level,
  anchor: index === 2 ? text('Aplica sozinho no dia a dia.', 'Applies it alone day to day.') : level.anchor,
}));

const EXPECTATION_LEVELS = [
  { name: text('Abaixo do esperado', 'Below expectations'), anchor: text('Demonstra o valor de forma ocasional.', 'Shows the value occasionally.') },
  { name: text('Dentro do esperado', 'Meets expectations'), anchor: text('Demonstra o valor de forma consistente.', 'Shows the value consistently.') },
  { name: text('Acima do esperado', 'Above expectations'), anchor: text('Demonstra o valor e inspira os colegas a fazer o mesmo.', 'Shows the value and inspires colleagues to do the same.') },
];

interface DemoCompetency {
  readonly code: string;
  readonly name: LocalizedText;
  readonly description: LocalizedText;
  readonly kind: CompetencyKind | null;
  readonly group: 'values' | 'behavioural' | 'technical' | 'leadership';
  readonly scale: 'proficiency' | 'expectation';
  readonly behaviours: readonly LocalizedText[];
  /** The Company Value a value cites (`org`'s demo codes). */
  readonly companyValue?: string;
}

const COMPETENCIES: readonly DemoCompetency[] = [
  { code: 'RESPEITO', name: text('Respeito', 'Respect'), description: text('Trata todas as pessoas com cortesia e consideração.', 'Treats everyone with courtesy and consideration.'), kind: null, group: 'values', scale: 'expectation', behaviours: [] },
  {
    code: 'SEGURANCA',
    name: text('Segurança em primeiro lugar', 'Safety first'),
    description: text('Coloca a segurança das pessoas acima do prazo.', 'Puts people\'s safety above deadlines.'),
    kind: null,
    group: 'values',
    scale: 'expectation',
    behaviours: [],
    companyValue: 'seguranca',
  },
  {
    code: 'JUNTOS',
    name: text('Fazer juntos', 'Do it together'),
    description: text('Busca a ajuda e as ideias de outras áreas antes de decidir sozinho.', 'Seeks help and ideas from other areas before deciding alone.'),
    kind: null,
    group: 'values',
    scale: 'expectation',
    behaviours: [],
    companyValue: 'juntos',
  },
  {
    code: 'RESULTADO',
    name: text('Dono do resultado', 'Own the result'),
    description: text('Assume o compromisso com o resultado e cumpre o que combina.', 'Commits to the result and keeps their word.'),
    kind: null,
    group: 'values',
    scale: 'expectation',
    behaviours: [],
    companyValue: 'resultado',
  },
  {
    code: 'COMUNICACAO',
    name: text('Comunicação', 'Communication'),
    description: text('Transmite informações com clareza e escuta com atenção.', 'Conveys information clearly and listens attentively.'),
    kind: 'skill',
    group: 'behavioural',
    scale: 'proficiency',
    behaviours: [text('Explica o trabalho de forma que os outros entendam.', 'Explains the work so others understand it.'), text('Confirma o que entendeu antes de agir.', 'Checks what they understood before acting.')],
  },
  {
    code: 'TRABALHO-EQUIPE',
    name: text('Trabalho em equipe', 'Teamwork'),
    description: text('Colabora com colegas de outras áreas para um objetivo comum.', 'Works with colleagues from other areas towards a common goal.'),
    kind: 'attitude',
    group: 'behavioural',
    scale: 'proficiency',
    behaviours: [text('Oferece ajuda quando o time está sobrecarregado.', 'Offers help when the team is overloaded.'), text('Compartilha o que aprendeu.', 'Shares what they learned.')],
  },
  {
    code: 'RESOLUCAO-PROBLEMAS',
    name: text('Resolução de problemas', 'Problem solving'),
    description: text('Encontra soluções para os problemas do dia a dia.', 'Finds solutions to everyday problems.'),
    kind: 'skill',
    group: 'behavioural',
    scale: 'proficiency',
    behaviours: [text('Identifica a causa antes de propor a solução.', 'Finds the cause before proposing a fix.'), text('Testa a solução e acompanha o resultado.', 'Tests the fix and follows up on the result.')],
  },
  {
    code: 'QUALIDADE-PROCESSOS',
    name: text('Qualidade e processos', 'Quality and processes'),
    description: text('Conhece os procedimentos de qualidade da área e os segue.', 'Knows the quality procedures of the area and follows them.'),
    kind: 'knowledge',
    group: 'technical',
    scale: 'proficiency',
    behaviours: [text('Registra não conformidades no sistema.', 'Records nonconformities in the system.'), text('Sugere melhorias nos procedimentos.', 'Suggests improvements to procedures.')],
  },
  {
    code: 'OPERACAO-SEGURA',
    name: text('Operação segura de equipamentos', 'Safe equipment operation'),
    description: text('Opera máquinas e equipamentos seguindo as normas de segurança.', 'Operates machines and equipment following safety rules.'),
    kind: 'skill',
    group: 'technical',
    scale: 'proficiency',
    behaviours: [text('Faz a checagem do equipamento antes do turno.', 'Checks the equipment before the shift.'), text('Usa os equipamentos de proteção corretos.', 'Uses the right protective equipment.')],
  },
  {
    code: 'DESENVOLVIMENTO-SOFTWARE',
    name: text('Desenvolvimento de software', 'Software development'),
    description: text('Conhece as linguagens, ferramentas e práticas usadas pelo time.', 'Knows the languages, tools and practices the team uses.'),
    kind: 'knowledge',
    group: 'technical',
    scale: 'proficiency',
    behaviours: [text('Escreve código revisável e testado.', 'Writes reviewable, tested code.'), text('Revisa o código dos colegas com cuidado.', 'Reviews colleagues\' code carefully.')],
  },
  {
    code: 'DESENVOLVER-PESSOAS',
    name: text('Desenvolvimento de pessoas', 'Developing people'),
    description: text('Ajuda cada pessoa do time a crescer.', 'Helps each person in the team grow.'),
    kind: 'attitude',
    group: 'leadership',
    scale: 'proficiency',
    behaviours: [text('Combina metas de desenvolvimento com cada pessoa.', 'Agrees development goals with each person.')],
  },
  {
    code: 'FEEDBACK',
    name: text('Dar e receber feedback', 'Giving and receiving feedback'),
    description: text('Conversa sobre desempenho com frequência e respeito.', 'Talks about performance often and respectfully.'),
    kind: 'skill',
    group: 'leadership',
    scale: 'proficiency',
    behaviours: [text('Dá exemplos concretos ao dar feedback.', 'Gives concrete examples when giving feedback.')],
  },
  {
    code: 'DECISAO',
    name: text('Tomada de decisão', 'Decision making'),
    description: text('Decide no tempo certo com as informações disponíveis.', 'Decides at the right time with the information available.'),
    kind: 'skill',
    group: 'leadership',
    scale: 'proficiency',
    behaviours: [text('Explica ao time o motivo das decisões.', 'Explains the reasons for decisions to the team.')],
  },
  {
    code: 'VISAO',
    name: text('Visão e planejamento', 'Vision and planning'),
    description: text('Organiza o trabalho do time pensando nos próximos meses.', 'Plans the team\'s work with the coming months in mind.'),
    kind: 'knowledge',
    group: 'leadership',
    scale: 'proficiency',
    behaviours: [text('Mantém um plano do trimestre atualizado.', 'Keeps a quarterly plan up to date.')],
  },
];

type Levels = Readonly<Record<string, number>>;

/** Profiles: scope → competency code → expected level. Families and levels are `org`'s demo keys. */
const ORGANIZATION: Levels = { 'RESPEITO': 2, 'SEGURANCA': 2, 'JUNTOS': 2, 'RESULTADO': 2, 'COMUNICACAO': 3, 'TRABALHO-EQUIPE': 3 };
const LEADERSHIP: Levels = { 'DESENVOLVER-PESSOAS': 3, 'FEEDBACK': 3, 'DECISAO': 3, 'VISAO': 3, 'COMUNICACAO': 4 };
const LEADERSHIP_NEXT: Levels = { ...LEADERSHIP, VISAO: 4 };
const FAMILIES: Readonly<Record<string, Levels>> = {
  production: { 'OPERACAO-SEGURA': 2, 'QUALIDADE-PROCESSOS': 2 },
  maintenance: { 'OPERACAO-SEGURA': 4, 'RESOLUCAO-PROBLEMAS': 3 },
};
const LEVELS: Readonly<Record<string, Levels>> = {
  P1: { 'RESOLUCAO-PROBLEMAS': 3 },
};
const FAMILY_LEVELS: readonly { family: string; level: string; levels: Levels }[] = [
  { family: 'quality', level: 'P1', levels: { 'QUALIDADE-PROCESSOS': 4, 'RESOLUCAO-PROBLEMAS': 4 } },
];
const JOBS: Readonly<Record<string, Levels>> = {
  'job:production-operator': { 'OPERACAO-SEGURA': 3, 'QUALIDADE-PROCESSOS': 2 },
  'job:software-developer': { 'DESENVOLVIMENTO-SOFTWARE': 3, 'RESOLUCAO-PROBLEMAS': 4, 'TRABALHO-EQUIPE': 4 },
};

/** A small stable hash, so levels are spread without following any attribute of the person. */
function spread(key: string): number {
  let hash = 7;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) % 100003;
  return hash;
}

const activeOn = (relationship: { start: LocalDate; end: LocalDate | null }, date: LocalDate) =>
  !LocalDate.isAfter(relationship.start, date) && (relationship.end === null || LocalDate.isAfter(relationship.end, date));

/** A filled part: a `DemoSeed` without dependencies, which this file declares once for the area. */
type DemoPart = Omit<DemoSeed, 'dependsOn'>;

/** The library, scales, profiles and assessments. */
const library: DemoPart = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    for (const item of groupStarterItems) await item.insert(ctx);
    const proficiencyV1 = await publishScale(ctx, {
      family: 'proficiencia',
      name: text('Proficiência', 'Proficiency'),
      levels: PROFICIENCY_LEVELS_V1,
      newId: story.id('competencies:scale:proficiencia:1'),
    });
    const proficiency = await publishScale(ctx, {
      family: 'proficiencia',
      name: text('Proficiência', 'Proficiency'),
      levels: PROFICIENCY_LEVELS,
      comparableWithPrevious: true,
      newId: story.id('competencies:scale:proficiencia:2'),
    });
    const expectation = await publishScale(ctx, {
      family: 'expectativa',
      name: text('Expectativa', 'Expectation'),
      levels: EXPECTATION_LEVELS,
      newId: story.id('competencies:scale:expectativa:1'),
    });

    const ids = new Map<string, Id>();
    for (const item of COMPETENCIES) {
      const id = story.id(`competencies:competency:${item.code}`);
      ids.set(item.code, id);
      const reworded = item.code === 'RESOLUCAO-PROBLEMAS';
      const created = await saveCompetency(ctx, {
        newId: id,
        code: item.code,
        name: item.name,
        description: reworded ? text('Resolve problemas.', 'Solves problems.') : item.description,
        kind: item.kind,
        groupCode: item.group,
        scaleVersionId: item.scale === 'expectation' ? expectation.id : (reworded ? proficiencyV1.id : proficiency.id),
        behaviours: item.behaviours.map(behaviour => ({ text: behaviour })),
        companyValue: item.companyValue ?? null,
      });
      if (reworded) {
        await saveCompetency(ctx, {
          id,
          code: item.code,
          name: item.name,
          description: item.description,
          kind: item.kind,
          groupCode: item.group,
          scaleVersionId: proficiency.id,
          behaviours: created.current.behaviours.map(behaviour => ({ id: behaviour.id, text: behaviour.text })),
          companyValue: item.companyValue ?? null,
        }, { expectedVersion: created.version });
      }
    }

    const rows = (levels: Levels) => Object.entries(levels).flatMap(([code, expectedLevel]) => {
      const competencyId = ids.get(code);
      return competencyId ? [{ competencyId, expectedLevel }] : [];
    });
    const familyId = (key: string) => story.id(`org:job-family:${key}`);
    const levelId = (code: string) => story.id(`org:job-level:${code}`);
    const since = story.date({ years: -3 });
    await saveProfileRows(ctx, { scope: { kind: 'organization' }, rows: rows(ORGANIZATION), validFrom: since });
    const leadership = await saveProfileRows(ctx, { scope: { kind: 'leadership' }, rows: rows(LEADERSHIP), validFrom: since });
    await saveProfileRows(ctx, { scope: { kind: 'leadership' }, rows: rows(LEADERSHIP_NEXT), validFrom: story.date({ months: 1 }), reason: 'Visão passa a ser esperada em nível avançado' }, { expectedVersion: leadership.version });
    for (const [key, levels] of Object.entries(FAMILIES)) {
      await saveProfileRows(ctx, { scope: { kind: 'job_family', refId: familyId(key) }, rows: rows(levels), validFrom: since });
    }
    for (const [code, levels] of Object.entries(LEVELS)) {
      await saveProfileRows(ctx, { scope: { kind: 'job_level', refId: levelId(code) }, rows: rows(levels), validFrom: since });
    }
    for (const entry of FAMILY_LEVELS) {
      await saveProfileRows(ctx, { scope: { kind: 'family_level', refId: familyId(entry.family), secondRefId: levelId(entry.level) }, rows: rows(entry.levels), validFrom: since });
    }
    for (const [jobKey, levels] of Object.entries(JOBS)) {
      await saveProfileRows(ctx, { scope: { kind: 'job', refId: story.job(jobKey).id }, rows: rows(levels), validFrom: since });
    }

    const protectedKeys = new Set<string>([
      ...story.personas.map(persona => persona.relationshipKey),
      ...story.cases.onLeave,
      story.cases.visibilityRestriction,
    ]);
    const previousYear = story.date({ months: -10 });
    const olderCycle = story.date({ years: -2, months: -10 });
    const assessed = story.relationships
      .filter(relationship => relationship.jobId !== null && (relationship.kind === 'employee' || relationship.kind === 'officer'))
      .filter(relationship => activeOn(relationship, previousYear))
      .filter((relationship, index) => index % 2 === 0 || protectedKeys.has(relationship.key));

    for (const [index, relationship] of assessed.entries()) {
      // A load whose people port does not know the story's cast (a test of the runner) records nothing.
      if (!(await people(ctx).employment(ctx, { relationshipId: relationship.id }))) continue;
      const profile = await resolveProfile(ctx, { relationshipId: relationship.id, date: previousYear });
      const rated = profile.entries.filter(entry => entry.scaleVersionId !== expectation.id);
      if (rated.length === 0) continue;
      const level = (code: string, salt: string) => {
        const value = (spread(`${relationship.key}:${code}:${salt}`) % 5) + 1;
        return protectedKeys.has(relationship.key) ? Math.max(value, 3) : value;
      };
      const levels = rated.map(entry => ({ competencyVersionId: entry.versionId, scaleVersionId: proficiency.id, level: level(entry.code, 'previous') }));
      const source = { kind: 'review_result' as const, id: story.id(`performance:review:previous-year:${relationship.key}`), version: 1 };
      await recordAssessments(ctx, { source, relationshipId: relationship.id, assessedOn: previousYear, levels });
      if (index === 3) {
        const [first, ...rest] = levels;
        if (first) {
          await recordAssessments(ctx, {
            source: { ...source, version: 2 },
            relationshipId: relationship.id,
            assessedOn: previousYear,
            levels: [{ ...first, level: Math.min(first.level + 1, 5) }, ...rest],
          });
        }
      }
      if (index < 12 && activeOn(relationship, olderCycle)) {
        await recordAssessments(ctx, {
          source: { kind: 'review_result', id: story.id(`performance:review:older:${relationship.key}`), version: 1 },
          relationshipId: relationship.id,
          assessedOn: olderCycle,
          levels: rated.map(entry => ({ competencyVersionId: entry.versionId, scaleVersionId: proficiencyV1.id, level: level(entry.code, 'older') })),
        });
      }
    }
  },
};

const parts: readonly (DemoPart | null)[] = [
  library,
  observations,
];

export const demo: DemoSeed = {
  dependsOn: ['structure', 'catalog', 'access', 'org', 'people'],
  async seed(ctx, story) {
    for (const part of parts) await part?.seed(ctx, story);
  },
};
