/**
 * Operation group `relationships/positions`'s share of the `people` area's demo ("Demo data":
 * position management is on, switched on by the real backfill, so that the invariant and the
 * vacancies are visible).
 *
 * It runs in the people area's demo, after every relationship is hired and placed, because the
 * backfill links the Assignments those hires wrote (the `org` area's demo runs before `people`'s).
 * Through the entry points only:
 *
 * - `enablePositions`: one Position per filled Assignment, linked to it;
 * - one `open` and one `frozen` Position in Production, and one `planned` in Technology.
 */
import { enablePositions, savePosition } from '../../../org';
import type { DemoStory } from '../../../../demo';
import type { CommandContext } from '../../../../kernel/http';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    await enablePositions(ctx, {});
    const production = story.unit('unit:production').id;
    const manaus = story.establishment('establishment:manaus').id;
    const today = story.date({ days: 0 });
    await savePosition(ctx, {
      newId: story.id('people:position:production-open'),
      number: 'PRD-101',
      title: 'Operador(a) de Produção — terceiro turno',
      unitId: production,
      jobId: story.job('job:production-operator').id,
      establishmentId: manaus,
      capacity: '1',
      state: 'open',
      validFrom: today,
    });
    await savePosition(ctx, {
      newId: story.id('people:position:production-frozen'),
      number: 'PRD-102',
      title: 'Líder de Turno — linha 2',
      unitId: production,
      jobId: story.job('job:shift-leader').id,
      establishmentId: manaus,
      capacity: '1',
      state: 'frozen',
      validFrom: today,
      reason: 'Contratação suspensa até a revisão do orçamento',
    });
    await savePosition(ctx, {
      newId: story.id('people:position:technology-planned'),
      number: 'TEC-101',
      title: 'Desenvolvedor(a) de Software — dados',
      unitId: story.unit('unit:technology').id,
      jobId: story.job('job:software-developer').id,
      establishmentId: story.establishment('establishment:sao-paulo').id,
      capacity: '1',
      state: 'planned',
      validFrom: story.date({ months: 2 }),
    });
  },
};
