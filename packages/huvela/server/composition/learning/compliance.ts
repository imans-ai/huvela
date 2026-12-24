/**
 * Composition registration of operation group `compliance` of the `learning` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/learning.ts`, in the group order.
 */
import { registerStartCheck } from '../../areas/journeys/ports';
import { discoverTrainingReminders, sendTrainingReminder, trainingAgenda, trainingEscalation, trainingReminder, trainingReminderWork, trainingStartCheck } from '../../areas/learning';
import { registerAgendaSource } from '../../kernel/agenda';
import { subjectKinds } from '../../kernel/ids';
import { registerNotificationType } from '../../kernel/notifications';
import { registerHourlyWork, registerWorkHandler } from '../../kernel/scheduler';

export function register(): void {
  subjectKinds.register('learning_requirement', 'learning');
  registerStartCheck(trainingStartCheck);
  registerAgendaSource(trainingAgenda);
  registerNotificationType(trainingReminder);
  registerNotificationType(trainingEscalation);
  registerWorkHandler(trainingReminderWork, sendTrainingReminder);
  registerHourlyWork('learning.training_due', async (ctx) => {
    await discoverTrainingReminders(ctx, undefined);
  });
}
