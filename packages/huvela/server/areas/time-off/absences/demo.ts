/**
 * Operation group `absences`'s part of the `time-off` area's demo (the leaves already in the
 * story): the story's three absences, recorded through the group's own write path with the story's
 * ids, so that the people area's overlay, the directory and the Acting Manager case all see them.
 *
 * - Beatriz Fontes (`marketing-analyst-on-leave`): maternity leave A−40 to A+79.
 * - Cleide Arruda (`operator-on-sick-leave`): sickness A−10 to A+20, expected end estimated; the
 *   pack splits it into the employer's fifteen days (to A+4) and the benefit pending from A+5.
 * - Hélio Monteverde (`maintenance-coordinator`): sickness A−25 to A+35, expected end estimated.
 *
 * Certificates, the Benefit Case, the confirmed Protection Fact and the Formalities of these leaves
 * are the leaves and formalities groups' parts. The story's dates are relative to the anchor and
 * every leave started before it, so the write is retroactive: the demo records them through the
 * area's own write path (`recordForArea`, origin `hr`), which has no preview to show and still
 * refuses a locked period.
 *
 * A leave whose relationship the people port does not know is left out: the development load
 * answers the port from the story's cast, while a bare test context (the runner's own test) has an
 * empty fake port.
 */
import type { DemoAbsence, DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { people } from '../../../kernel/people-port';
import { recordForArea } from './system-writes';

/** The statutory type of each story absence kind, in the Brazil pack the story's leaves are in. */
const TYPES: Readonly<Record<DemoAbsence['kind'], string>> = {
  maternity_leave: 'br.maternity',
  sick_leave: 'br.sickness',
  parental_leave: 'br.paternity',
  unpaid_leave: 'br.unpaid_leave',
};

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  for (const absence of story.absences) {
    if (!(await people(ctx).employment(ctx, { relationshipId: absence.relationshipId }))) continue;
    const sickness = absence.kind === 'sick_leave';
    const input = {
      id: absence.id,
      relationshipId: absence.relationshipId,
      typeCode: TYPES[absence.kind],
      startsOn: absence.from,
      endsOn: absence.to,
      expectedEnd: absence.to,
      expectedEndEstimated: sickness,
      origin: 'hr' as const,
    };
    await recordForArea(ctx, input);
  }
}

export const demo = { seed };
