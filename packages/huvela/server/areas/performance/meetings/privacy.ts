/**
 * Processing Registry declarations of operation group `meetings` of the `performance` area:
 *
 * - `performance.one_on_ones`: 1:1 Series, Meetings, agenda, Shared Notes, action items and handover
 *   notes (Data Class `performance`; the manager's relationship `employment`). Legitimate interest;
 *   retained as Feedback is, counted from the Meeting (disposal proposed 3 years after, a default
 *   listed for specialist validation). The export returns the series a Person was in.
 * - `performance.author_notes`: Author Notes, readable in the product only by their author, and
 *   personal data about the other participant: the export returns those the Person wrote and, for
 *   the privacy officer's review, those written about them; a Legal Hold blocks their disposal like
 *   any other (disposal proposed 12 months after the Meeting, restricted 30 days after the series
 *   ends).
 *
 * Spread into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { eraseAuthorNotes, eraseOneOnOnes, exportAuthorNotes, exportOneOnOnes } from './records';
import { performanceActionItem, performanceAgendaItem, performanceAuthorNote, performanceHandoverNote, performanceMeeting, performanceOneOnOneSeries } from './schema';

export const privacy = [
  {
    activity: 'performance.one_on_ones',
    purposeKey: 'huvela.performance.privacy.one_on_ones',
    dataClasses: ['performance', 'employment'],
    tables: [performanceOneOnOneSeries, performanceMeeting, performanceAgendaItem, performanceActionItem, performanceHandoverNote],
    legalBasis: 'legitimate_interest',
    retention: 'performance.one_on_ones',
    export: exportOneOnOnes,
    erase: eraseOneOnOnes,
  },
  {
    activity: 'performance.author_notes',
    purposeKey: 'huvela.performance.privacy.author_notes',
    dataClasses: ['performance'],
    tables: [performanceAuthorNote],
    legalBasis: 'legitimate_interest',
    retention: 'performance.author_notes',
    export: exportAuthorNotes,
    erase: eraseAuthorNotes,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
