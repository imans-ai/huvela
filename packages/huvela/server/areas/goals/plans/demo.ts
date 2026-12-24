/**
 * Operation group `plans`'s part of the `goals` area's demo (the first share), through the group's
 * own write paths at the day each happened (`at`), with ids derived from story keys
 * (`goals:goal:…`). Read by the area's `demo.ts`; never in the production bundle. Titles are what a
 * customer would have typed, in Brazilian Portuguese (European Portuguese for the Lisbon team).
 *
 * - Organization goals of the annual cycle, each with an Accountable from the board: revenue (a
 *   currency Key Result in BRL), scrap at the plants (aspirational), and a qualitative goal with no
 *   Key Results.
 * - Unit goals: Fábrica Manaus (scrap rate, and a `maintain` line on scheduled inspections, never a
 *   count of accidents), Comercial (revenue in BRL), Vendas Europa (revenue in EUR), Pessoas and
 *   Tecnologia (milestones; Tecnologia's restricted to its unit), and the plant cycle's goal for
 *   Produção.
 * - Person goals: the plant operator's goal set by his coordinator and his own, which he made
 *   visible to the Organization; the coordinator's own with the maintenance coordinator as a
 *   Contributor; the HR analyst's still a draft; the payroll analyst's active; two drafts of the
 *   coordinator in the Q4 cycle, which asks for plan approval, not yet submitted. An external
 *   worker has no plan.
 *
 * No ranking, no headline score, no outcome that tracks a protected characteristic; no Reading yet,
 * so these lines read "not measured" until the `updates` group's demo adds its share.
 */
import { type DemoStory, at } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { demoCycleId } from '../cycles/demo';
import type { GoalOwner } from '../cycles/scope';
import type { Authority } from './authority';
import type { DefinitionInput } from './domain/definition';
import type { Visibility } from './domain/model';
import { writeAcknowledgement, writeActivation, writeAudience, writeDraft, writeEdit } from './goals';
import { startInitial } from './journey-work';
import { writeTemplate } from './templates';

interface DemoGoal {
  readonly key: string;
  readonly cycle: 'year' | 'q4' | 'plant-h2';
  readonly owner: { readonly unit: string } | { readonly relationship: string } | 'organization';
  readonly accountable?: string;
  readonly as: Authority;
  readonly by?: string;
  readonly visibility?: Visibility;
  readonly definition: DefinitionInput;
  readonly active: boolean;
  readonly contributors?: readonly string[];
}

const increase = (title: string, kind: 'number' | 'percentage' | 'currency', start: string, target: string, extra: { currency?: string; unitLabel?: string } = {}) =>
  ({ title, kind, direction: 'increase' as const, startValue: start, targetValue: target, ...extra });
const decrease = (title: string, kind: 'number' | 'percentage', start: string, target: string, extra: { unitLabel?: string } = {}) =>
  ({ title, kind, direction: 'decrease' as const, startValue: start, targetValue: target, ...extra });
const milestones = (title: string, items: readonly string[]) => ({ title, kind: 'milestone' as const, milestones: items.map(item => ({ title: item })) });

const GOALS: readonly DemoGoal[] = [
  {
    key: 'receita',
    cycle: 'year',
    owner: 'organization',
    accountable: 'relationship:ceo',
    as: 'steward',
    active: true,
    definition: {
      title: 'Crescer a receita com rentabilidade',
      description: 'Receita líquida consolidada do grupo, sem abrir mão da margem.',
      keyResults: [increase('Receita líquida consolidada', 'currency', '180000000', '200000000', { currency: 'BRL' })],
    },
  },
  {
    key: 'refugo-plantas',
    cycle: 'year',
    owner: 'organization',
    accountable: 'relationship:operations-director',
    as: 'steward',
    active: true,
    definition: {
      title: 'Reduzir o refugo em todas as plantas',
      ambition: 'aspirational',
      keyResults: [decrease('Refugo médio das plantas', 'percentage', '5', '3')],
    },
  },
  {
    key: 'seguranca',
    cycle: 'year',
    owner: 'organization',
    accountable: 'relationship:corporate-director',
    as: 'steward',
    active: true,
    definition: {
      title: 'Ser referência em cuidado com as pessoas',
      description: 'Uma meta qualitativa: avaliada pela situação declarada e pelo resultado, sem percentual.',
    },
  },
  {
    key: 'fabrica-refugo',
    cycle: 'year',
    owner: { unit: 'unit:manaus-plant' },
    as: 'steward',
    active: true,
    definition: {
      title: 'Reduzir o refugo da Fábrica Manaus',
      keyResults: [
        decrease('Taxa de refugo da fábrica', 'percentage', '5', '3.5'),
        {
          title: 'Inspeções programadas de equipamentos concluídas',
          kind: 'percentage',
          direction: 'maintain',
          bound: 'at_least',
          lowerValue: '95',
          observationCadence: 'weekly',
        },
      ],
    },
  },
  {
    key: 'comercial-receita',
    cycle: 'year',
    owner: { unit: 'unit:commercial' },
    as: 'steward',
    active: true,
    definition: { title: 'Crescer a receita do mercado interno', keyResults: [increase('Receita do mercado interno', 'currency', '150000000', '165000000', { currency: 'BRL' })] },
  },
  {
    key: 'europa-receita',
    cycle: 'year',
    owner: { unit: 'unit:europe-sales' },
    as: 'steward',
    active: true,
    definition: { title: 'Aumentar as vendas na Europa', keyResults: [increase('Receita da equipa europeia', 'currency', '4000000', '4600000', { currency: 'EUR' })] },
  },
  {
    key: 'pessoas-integracao',
    cycle: 'year',
    owner: { unit: 'unit:people' },
    as: 'steward',
    active: true,
    definition: { title: 'Renovar a integração de novos colaboradores', keyResults: [milestones('Novo programa de integração', ['Mapear a jornada atual', 'Desenhar o roteiro', 'Piloto na Fábrica Manaus', 'Implantação em todas as unidades'])] },
  },
  {
    key: 'tecnologia-sistemas',
    cycle: 'year',
    owner: { unit: 'unit:technology' },
    as: 'steward',
    visibility: 'restricted',
    active: true,
    definition: { title: 'Migrar os sistemas da fábrica para a nuvem', keyResults: [milestones('Migração', ['Inventário dos sistemas', 'Ambiente de testes', 'Migração do MES', 'Desligar o datacenter local'])] },
  },
  {
    key: 'producao-linha-2',
    cycle: 'plant-h2',
    owner: { unit: 'unit:production' },
    as: 'steward',
    active: true,
    definition: { title: 'Estabilizar a linha 2', keyResults: [decrease('Paradas não planejadas da linha 2', 'number', '14', '6', { unitLabel: 'horas por mês' })] },
  },
  {
    key: 'operador-retrabalho',
    cycle: 'year',
    owner: { relationship: 'relationship:operator' },
    as: 'manager',
    by: 'relationship:production-coordinator',
    active: true,
    definition: { title: 'Reduzir o retrabalho na envasadora', keyResults: [decrease('Retrabalho na envasadora', 'percentage', '6', '2')] },
  },
  {
    key: 'operador-trilha',
    cycle: 'year',
    owner: { relationship: 'relationship:operator' },
    as: 'owner',
    visibility: 'organization',
    active: true,
    definition: { title: 'Concluir a trilha de operação segura', keyResults: [milestones('Trilha de operação segura', ['Módulo de bloqueio e etiquetagem', 'Módulo de empilhadeira', 'Avaliação prática'])] },
  },
  {
    key: 'coordenadora-paradas',
    cycle: 'year',
    owner: { relationship: 'relationship:production-coordinator' },
    as: 'owner',
    active: true,
    contributors: ['relationship:maintenance-coordinator'],
    definition: { title: 'Reduzir as paradas não planejadas da Produção', keyResults: [decrease('Horas de parada não planejada', 'number', '40', '20', { unitLabel: 'horas por mês' })] },
  },
  {
    key: 'analista-rh-integracao',
    cycle: 'year',
    owner: { relationship: 'relationship:hr-analyst' },
    as: 'owner',
    active: false,
    definition: { title: 'Revisar o roteiro de integração das plantas', keyResults: [milestones('Roteiro revisado', ['Ouvir os coordenadores', 'Nova versão do roteiro'])] },
  },
  {
    key: 'analista-folha-conferencia',
    cycle: 'year',
    owner: { relationship: 'relationship:payroll-analyst' },
    as: 'owner',
    active: true,
    definition: { title: 'Automatizar a conferência da folha', keyResults: [{ title: 'Conferência automática em produção', kind: 'binary' }] },
  },
  {
    key: 'empresa-q4-turnos',
    cycle: 'q4',
    owner: 'organization',
    as: 'accountable',
    accountable: 'relationship:people-manager',
    active: false,
    definition: { title: 'Reduzir falhas na passagem de turno' },
  },
  {
    key: 'producao-q4-turnos',
    cycle: 'q4',
    owner: { unit: 'unit:production' },
    as: 'accountable',
    accountable: 'relationship:production-coordinator',
    active: false,
    definition: { title: 'Padronizar a passagem de turno em Manaus' },
  },
  {
    key: 'coordenadora-q4-turnos',
    cycle: 'q4',
    owner: { relationship: 'relationship:production-coordinator' },
    as: 'owner',
    active: false,
    definition: { title: 'Implantar a nova passagem de turno', weight: '0.6', keyResults: [{ title: 'Passagem de turno padronizada nos três turnos', kind: 'binary' }] },
  },
  {
    key: 'coordenadora-q4-treinamento',
    cycle: 'q4',
    owner: { relationship: 'relationship:production-coordinator' },
    as: 'owner',
    active: false,
    definition: { title: 'Formar dois operadores multifuncionais', weight: '0.3', keyResults: [increase('Operadores formados', 'number', '0', '2', { unitLabel: 'pessoas' })] },
  },
];

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const { year } = LocalDate.parts(story.anchor);
    const latest = story.date({ days: -1 });
    const when = (month: number, dayOfMonth: number) => LocalDate.min(LocalDate.of(year, month, dayOfMonth), latest);
    const relationshipId = (key: string) => story.relationship(key).id;
    const firstMonth = await writeTemplate(ctx, {
      title: 'Conhecer a rotina da equipe', description: 'Combinar as primeiras entregas com a gestão direta.',
      keyResults: [{ title: 'Rotina de passagem de turno praticada com a equipe', kind: 'binary' }],
    }, story.id('goals:template:first-month'));
    const improvement = await writeTemplate(ctx, {
      title: 'Melhorar um processo da área', ambition: 'aspirational',
      keyResults: [{ title: 'Proposta de melhoria discutida com a equipe', kind: 'binary' }],
    }, story.id('goals:template:improvement'));
    await startInitial(ctx, {
      journeyId: story.id('goals:journey:recent-hire'), itemKey: 'initial-goals', relationshipId: relationshipId('relationship:recent-hire-on-trial'),
      params: { templateIds: [firstMonth.id, improvement.id] },
    });
    for (const item of GOALS) {
      const owner: GoalOwner = item.owner === 'organization'
        ? { kind: 'organization' }
        : 'unit' in item.owner
          ? { kind: 'org_unit', unitId: story.unit(item.owner.unit).id }
          : { kind: 'relationship', relationshipId: relationshipId(item.owner.relationship) };
      const drafted = item.cycle === 'q4' ? when(10, 5) : item.cycle === 'plant-h2' ? when(7, 10) : when(2, 5);
      const goal = await at(ctx, drafted, past => writeDraft(past, {
        newId: story.id(`goals:goal:${item.key}`),
        cycleId: demoCycleId(story, item.cycle),
        owner,
        definition: item.definition,
        visibility: item.visibility ?? null,
        accountableRelationshipId: item.accountable ? relationshipId(item.accountable) : null,
      }, { as: item.as, ...(item.by ? { asRelationshipId: relationshipId(item.by) } : {}) }));
      if (item.contributors) {
        await at(ctx, drafted, past => writeAudience(past, { goalId: goal.id, contributors: item.contributors!.map(key => ({ relationshipId: relationshipId(key) })) }, { as: item.as }));
      }
      if (item.active) {
        const activated = item.cycle === 'plant-h2' ? when(7, 20) : when(2, 10);
        await at(ctx, activated, past => writeActivation(past, { goalId: goal.id }, { as: item.as }));
        if (item.key === 'operador-retrabalho') {
          await at(ctx, LocalDate.addDays(activated, 1), past => writeAcknowledgement(past, {
            goalId: goal.id,
            disagreement: 'O cronograma precisa prever a parada programada da linha.',
          }, { as: 'owner', asRelationshipId: relationshipId('relationship:operator') }));
        }
        if (item.key === 'seguranca') {
          const revised = when(10, 18);
          await at(ctx, revised, past => writeEdit(past, {
            goalId: goal.id,
            definition: { ...item.definition, title: 'Fortalecer as rotinas de cuidado nas equipes' },
            reason: 'O novo título explicita o foco nas rotinas das equipes.',
          }, { as: 'steward' }));
        }
      }
    }
  },
};
