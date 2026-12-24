/**
 * The changes part of the `time-off` area's demo: "one amendment pending" among the request states.
 * The requests group's part seeds the approved, upcoming request of the marketing coordinator
 * (`time-off:request:approved`); this part asks, as the worker would, to move it a week later, with
 * a real Approval Case waiting for her manager. When that request is not there (the bare runner
 * context, or its dates fell elsewhere), or the week after collides with something, it does
 * nothing.
 */
import type { DemoStory } from '../../../../demo';
import { HuvelaError } from '../../../../kernel/errors';
import type { CommandContext } from '../../../../kernel/http';
import { LocalDate } from '../../../../kernel/time';
import { loadRequest } from '../common';
import { seedAmendment } from './changes';

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  const requestId = story.id('time-off:request:approved');
  let loaded;
  try {
    loaded = await loadRequest(ctx, requestId);
  }
  catch (error) {
    if (error instanceof HuvelaError) return;
    throw error;
  }
  const first = loaded.periods[0];
  if (!first || loaded.row.state !== 'approved') return;
  try {
    await seedAmendment(ctx, {
      id: story.id('time-off:request:amendment-pending'),
      requestId,
      periods: loaded.periods.map(period => ({ startsOn: LocalDate.addDays(period.startsOn, 7), endsOn: LocalDate.addDays(period.endsOn, 7), dayPart: period.dayPart })),
      note: 'Preciso adiar uma semana: a formatura do meu irmão mudou de data.',
    });
  }
  catch (error) {
    // The week after holds a holiday or another absence: the story keeps the approved request as it is.
    if (!(error instanceof HuvelaError)) throw error;
  }
}

export const demo = { seed };
