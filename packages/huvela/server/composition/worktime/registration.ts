/**
 * Composition registration of operation group `registration` of the `worktime` area: wires its port
 * implementations, handlers, subscribers and jobs. Run at boot by `server/composition/worktime.ts`,
 * in the group order.
 */
import { registerStatutorySigner } from '../../areas/worktime';
import { registerPortImplementation } from '../../kernel/country';
import { detachedSigning, signDetached } from '../../kernel/documents';
import { brFiles } from '../../packs/br/worktime';

export function register(): void {
  registerPortImplementation(brFiles);
  registerStatutorySigner(async (ctx, input) => detachedSigning(input.holder) ? (await signDetached(ctx, input)).signature : null);
}
