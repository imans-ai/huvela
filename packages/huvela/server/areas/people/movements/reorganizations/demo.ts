/**
 * Operation group `movements/reorganizations`'s part of the `people` area's demo: a submitted
 * Reorganization and a draft with a merge, a move and a closure, so that every state of the planner
 * shows, written through the group's write paths with ids derived from story keys.
 *
 * Both plans take effect on the first day of the next calendar quarter after the anchor date.
 *
 * - Submitted (waiting for approval): Technology reports straight to the group. It holds the
 *   Technology unit, so no other plan touching it can be submitted meanwhile.
 * - Draft, in this order: Sales is renamed "Vendas e Marketing" and Marketing closes into it (its
 *   three people move there keeping their Jobs; their reporting line follows the unit head); a
 *   "Inteligência Comercial" team is created under Commercial; Maintenance moves from the plant to
 *   Operations; Quality closes and its two analysts move to Production; and Technology is renamed
 *   "Tecnologia e Dados", which names a unit of the submitted plan: the page says so, and one undo
 *   clears it. The draft's preview shows the chart before and after, the manager changes and the
 *   access diff, and nothing is written.
 */
import type { DemoStory } from '../../../../demo';
import type { CommandContext } from '../../../../kernel/http';
import { LocalDate } from '../../../../kernel/time';
import { savePlan, submitPlan } from './reorganizations';

const MARKETING = ['relationship:marketing-coordinator', 'relationship:marketing-analyst', 'relationship:marketing-analyst-on-leave'];
const QUALITY = ['relationship:quality-analyst', 'relationship:quality-analyst-2', 'relationship:operator-7'];

/** The first day of the calendar quarter after a date. */
function nextQuarter(date: LocalDate): LocalDate {
  const [year, month] = date.split('-').map(Number) as [number, number];
  const start = Math.floor((month - 1) / 3) * 3 + 4;
  return LocalDate.parse(start > 12 ? `${year + 1}-01-01` : `${year}-${String(start).padStart(2, '0')}-01`);
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const unit = (key: string) => story.unit(key).id;
    const moveTo = (keys: readonly string[], unitId: ReturnType<typeof unit>) => keys.map(key => ({ relationshipId: story.relationship(key).id, changes: { assignment: { unitId } } }));
    const effectiveDate = nextQuarter(story.anchor);

    const technology = await savePlan(ctx, {
      newId: story.id('movements-reorganizations:technology-to-group'),
      name: 'Tecnologia ligada ao Grupo',
      effectiveDate,
      operations: [{ op: 'move', unitId: unit('unit:technology'), parentId: unit('unit:group') }],
      note: 'A área de Tecnologia passa a responder diretamente à presidência.',
    }, { checkAccess: false });
    await submitPlan(ctx, technology.id, { checkAccess: false });

    await savePlan(ctx, {
      newId: story.id('movements-reorganizations:marketing-into-sales'),
      name: 'Integração de Marketing a Vendas',
      effectiveDate,
      operations: [
        { op: 'rename', unitId: unit('unit:sales'), name: 'Vendas e Marketing' },
        { op: 'close', unitId: unit('unit:marketing') },
        { op: 'create', ref: 'inteligencia-comercial', newId: story.id('movements-reorganizations:marketing-into-sales:intelligence'), name: 'Inteligência Comercial', typeCode: 'team', parentId: unit('unit:commercial') },
        { op: 'move', unitId: unit('unit:maintenance'), parentId: unit('unit:operations') },
        { op: 'close', unitId: unit('unit:quality') },
        { op: 'rename', unitId: unit('unit:technology'), name: 'Tecnologia e Dados' },
      ],
      moves: [...moveTo(MARKETING, unit('unit:sales')), ...moveTo(QUALITY, unit('unit:production'))],
      appointments: [],
      note: 'Uma só equipe comercial, sob a gerência de Vendas, a partir do próximo trimestre; a Qualidade passa a fazer parte da Produção.',
    }, { checkAccess: false });
  },
};
