/**
 * Operation group `cycles`'s part of the `goals` area's demo (the first share): the cycles of the
 * anchor's year, through the group's own write path, with ids derived from story keys
 * (`goals:cycle:…`). Read by the area's `demo.ts`; never in the production bundle.
 *
 * - "<year>": the Organization's annual cycle, in execution, approval `none`, weights off.
 * - "Q4 <year>": a child of the annual cycle, with approval on activation and change, goal weights
 *   on and biweekly updates (its plans are not submitted).
 * - "Fábrica Manaus 2º semestre": scoped to the plant, monthly updates, so that two cycles run side
 *   by side.
 *
 * The sealed cycles and their results come from the `closing` group's demo.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { writeCycle } from './cycles';

/** The ids of the demo's cycles, for the other groups' parts. */
export const demoCycleId = (story: DemoStory, key: 'year' | 'q4' | 'plant-h2'): Id => story.id(`goals:cycle:${key}`);

const SAO_PAULO = TimeZone.parse('America/Sao_Paulo');

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const { year } = LocalDate.parts(story.anchor);
    const on = (month: number, dayOfMonth: number) => LocalDate.of(year, month, dayOfMonth);
    await writeCycle(ctx, {
      newId: demoCycleId(story, 'year'),
      code: `${year}`,
      name: `${year}`,
      startsOn: on(1, 1),
      endsOn: on(12, 31),
      scope: { kind: 'organization' },
      timeZone: SAO_PAULO,
      planLockOn: on(2, 15),
      closingOpensOn: on(12, 1),
      settings: { approval: 'none', goalWeights: false, updateCadence: 'biweekly' },
    });
    await writeCycle(ctx, {
      newId: demoCycleId(story, 'q4'),
      code: `q4-${year}`,
      name: `Q4 ${year}`,
      startsOn: on(10, 1),
      endsOn: on(12, 31),
      parentId: demoCycleId(story, 'year'),
      scope: { kind: 'organization' },
      timeZone: SAO_PAULO,
      planLockOn: on(10, 15),
      closingOpensOn: on(12, 15),
      settings: { approval: 'on_activation_and_change', goalWeights: true, updateCadence: 'biweekly' },
    });
    await writeCycle(ctx, {
      newId: demoCycleId(story, 'plant-h2'),
      code: `fabrica-manaus-${year}-s2`,
      name: 'Fábrica Manaus 2º semestre',
      startsOn: on(7, 1),
      endsOn: on(12, 31),
      scope: { kind: 'org_unit', unitId: story.unit('unit:manaus-plant').id },
      timeZone: TimeZone.parse('America/Manaus'),
      planLockOn: on(7, 31),
      closingOpensOn: on(12, 1),
      settings: { updateCadence: 'monthly' },
    });
  },
};
