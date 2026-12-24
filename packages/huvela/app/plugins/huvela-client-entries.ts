/**
 * Evaluates every client entry point (`app/client-entries.ts`) when the app boots, so that each
 * one's frame contributions (`registerRecordTab` and the like, `app/areas/people`) are registered
 * before any page renders, whichever page is opened first.
 */
import '../client-entries';
import { useClassifyGap } from '../areas/time-off';
import { registerAttendanceGapClassification } from '../areas/worktime';

registerAttendanceGapClassification(useClassifyGap);

export default defineNuxtPlugin(() => {});
