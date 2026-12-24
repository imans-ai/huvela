/**
 * Composition registration of operation group `explorer` of the `insights` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/insights.ts`, in the group order.
 */
import { EXPLORE, SHARE, expireSavedView, expireSavedViewWork, pinboardKind, savedViewKind } from '../../areas/insights';
import { registerCapability } from '../../kernel/access';
import { subjectKinds } from '../../kernel/ids';
import { registerWorkHandler } from '../../kernel/scheduler';

export function register(): void {
  for (const kind of [savedViewKind, pinboardKind]) subjectKinds.register(kind, 'insights');
  for (const capability of [EXPLORE, SHARE]) registerCapability(capability, { owner: 'insights', stages: ['worker'], self: 'none', manager: 'none' });
  registerWorkHandler(expireSavedViewWork, async (ctx, work) => {
    await expireSavedView(ctx, work.payload);
  });
}
