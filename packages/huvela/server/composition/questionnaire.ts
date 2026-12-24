/**
 * Composition registration of the `questionnaire` kernel module: registers its subject kinds
 * (versions, collections, admissions, identified responses, Organization minimums), its due work
 * (the disposal of idle drafts and of surveys left open for 24 months) and the sender of its
 * reminders, which emits the area's notification type through the notifications kernel. Run once at
 * boot by the composition root, in a fixed order.
 */
import { type NotificationType, emit } from '../kernel/notifications';
import { registerQuestionnaireKinds, registerQuestionnaireWork, registerReminderSender } from '../kernel/questionnaire';

export function register(): void {
  registerQuestionnaireKinds();
  registerQuestionnaireWork();
  registerReminderSender(async (ctx, delivery) => {
    await emit(ctx, {
      type: delivery.notification.type as NotificationType,
      recipients: delivery.recipients,
      subject: delivery.subject,
      ...(delivery.notification.params ? { params: delivery.notification.params } : {}),
      ...(delivery.notification.key ? { key: delivery.notification.key } : {}),
    });
  });
}
