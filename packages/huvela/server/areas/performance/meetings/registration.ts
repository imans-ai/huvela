import { managementChanged } from '../../people';
import { subjectKinds } from '../../../kernel/ids';
import { subscribe } from '../../../kernel/outbox';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { authorNoteKind, meetingKind, seriesKind } from './common';
import { managerSeriesCheck, onManagementChanged } from './reactions';
import { reconcileManagerSeries } from './series';

export function registerMeetings(): void {
  for (const kind of [seriesKind, meetingKind, authorNoteKind]) subjectKinds.register(kind, 'performance');
  subscribe(managementChanged, {
    name: 'performance.endManagerSeries',
    handle: (ctx, event) => onManagementChanged(ctx, {
      eventId: event.id,
      subject: event.subject,
      effectiveDate: event.data.effectiveDate,
      relationshipIds: event.data.relationshipIds ?? null,
    }),
  });
  registerWorkHandler(managerSeriesCheck, async (ctx, work) => {
    await reconcileManagerSeries(ctx, { relationshipIds: work.payload.relationshipIds, on: work.payload.on });
  });
}
