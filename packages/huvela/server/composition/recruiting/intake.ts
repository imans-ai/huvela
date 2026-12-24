/**
 * Composition registration of operation group `intake` of the `recruiting` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/recruiting.ts`, in the group order.
 */
import { applicationSheet, intakeKind, lapseIntake, lapseIntakeWork } from '../../areas/recruiting';
import { subjectKinds } from '../../kernel/ids';
import { registerSheet } from '../../kernel/import';
import { registerWorkHandler } from '../../kernel/scheduler';

export function register(): void {
  subjectKinds.register(intakeKind, 'recruiting');
  registerSheet(applicationSheet);
  registerWorkHandler(lapseIntakeWork, async (ctx, work) => lapseIntake(ctx, work.payload.id));
}
