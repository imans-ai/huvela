/**
 * Operation group `calibration`'s part of the `performance` area's demo: `null`, or `{ seed(ctx,
 * story) }` adding this group's facts through entry points, with ids derived from story keys. The
 * area's `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoStory, asPersona, at } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { DEMO_KEYS } from '../cycles/demo';
import { PERFORMANCE_CALIBRATE, TALENT_READ } from './access';
import { concludeSession, confirmUnchanged, openSession, recordDecision, saveSession } from './sessions';

/** Runs between the Conclusions and releases of the annual reviews. */
export async function seedOperationsCalibration(ctx: CommandContext, story: DemoStory, reviewIds: Id[]) {
  if (reviewIds.length < 3) return;
  await at(ctx, story.date({ days: -5 }), past => asPersona(past, {
    story, persona: 'administrator', permissions: [PERFORMANCE_CALIBRATE, TALENT_READ],
  }, async (actor) => {
    const draft = await saveSession(actor, { cycleId: story.id(DEMO_KEYS.annual), name: 'Calibração de Operações', reviewIds,
      guideline: { below: 10, meets: 55, above: 30, outstanding: 5 } });
    let current = await openSession(actor, { sessionId: draft.id }, { expectedVersion: draft.version });
    for (const [index, reviewId] of reviewIds.entries()) {
      current = index < 3
        ? await recordDecision(actor, { sessionId: draft.id, reviewId, field: 'potential', newValue: index === 1 ? 'deepen' : 'expand', proposedBy: draft.facilitator,
            justification: 'O grupo comparou exemplos de autonomia na preparação do turno.' }, { expectedVersion: current.version })
        : await confirmUnchanged(actor, { sessionId: draft.id, reviewId }, { expectedVersion: current.version });
    }
    await concludeSession(actor, { sessionId: draft.id }, { expectedVersion: current.version });
  }));
}

export const demo = null;
