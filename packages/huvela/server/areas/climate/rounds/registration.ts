/**
 * What operation group `rounds` registers at boot, called from its composition file: the subject
 * kinds of the Round and the Series, and the due work that opens and closes a Round on time.
 */
import { subjectKinds } from '../../../kernel/ids';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { closeRoundWork, openRoundWork, roundKind, seriesKind } from './kinds';
import { onSuggestionWindowDue, rollSuggestionWindow } from './listening';
import { onCloseDue, onOpenDue } from './rounds';

export function registerRounds(): void {
  subjectKinds.register(roundKind, 'climate');
  subjectKinds.register(seriesKind, 'climate');
  registerWorkHandler(openRoundWork, async (ctx, work) => onOpenDue(ctx, work.payload.roundId));
  registerWorkHandler(closeRoundWork, async (ctx, work) => onCloseDue(ctx, work.payload.roundId));
  registerWorkHandler(rollSuggestionWindow, async (ctx, work) => onSuggestionWindowDue(ctx, work.payload.seriesId));
}
