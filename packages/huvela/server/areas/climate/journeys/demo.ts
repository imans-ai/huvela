import { and, eq } from 'drizzle-orm';
import { at, type DemoStory } from '../../../demo';
import { type CommandContext, withActor } from '../../../kernel/http';
import { submitAnswers } from '../../../kernel/questionnaire';
import { LocalDate } from '../../../kernel/time';
import { climateRoundAudience } from '../rounds/schema';
import { listeningOwner } from '../surveys/demo';
import { publishSurvey, saveSurveyDraft } from '../surveys/surveys';
import { admitJourney, recordJourneyOccurrence, saveJourneySeries } from './occurrences';
import { climateJourneyWindow } from './schema';
import { onboardingTrigger } from './triggers';
import { closeJourneyWindow, windowOf } from './windows';

async function seed(loader: CommandContext, story: DemoStory): Promise<void> {
  const ctx = listeningOwner(loader, story);
  const earliest = windowOf(story.date({ months: -13 })).startsOn;
  const survey = await at(ctx, LocalDate.addDays(earliest, -30), async (past) => {
    const draft = await saveSurveyDraft(past, { template: 'onboarding' });
    return publishSurvey(past, { surveyId: draft.id });
  });
  const series = await saveJourneySeries(ctx, { surveyId: survey.id, triggerKey: onboardingTrigger.key });

  for (const [n, offset] of [0, 3, 6].entries()) {
    const startsOn = LocalDate.addMonths(earliest, offset);
    const milestone = LocalDate.addDays(startsOn, 15);
    const endsOn = LocalDate.addMonths(startsOn, 3);
    const cast = story.relationships.filter(row => row.kind === 'employee' && row.start < milestone && row.end === null
      && row.key !== 'relationship:sales-representative-restricted').slice(0, n === 2 ? 2 : 7);

    await at(ctx, milestone, async (past) => {
      for (const [i, row] of cast.entries()) {
        const [id] = await recordJourneyOccurrence(past, {
          triggerKey: onboardingTrigger.key, occurrenceKey: `demo:${n}:${row.id}`, personId: row.personId,
          relationshipId: row.id, anchorDate: LocalDate.addDays(milestone, -30),
        });
        const userId = `demo-respondent:journey:${row.id}`;
        if (!id) throw new TypeError('Missing demo Journey Occurrence');
        await admitJourney(past, id, n === 2 && i === 1 ? undefined : userId);
        const [window] = await past.tx.select().from(climateJourneyWindow).where(and(
          eq(climateJourneyWindow.organizationId, past.organization.id), eq(climateJourneyWindow.seriesId, series.id), eq(climateJourneyWindow.startsOn, startsOn),
        ));
        const [member] = await past.tx.select().from(climateRoundAudience).where(and(eq(climateRoundAudience.organizationId, past.organization.id),
          eq(climateRoundAudience.roundId, window!.roundId), eq(climateRoundAudience.personId, row.personId)));
        if (!member?.admissionId || (n === 2 && i === 1)) continue;
        await submitAnswers(withActor(past, { kind: 'user', userId, name: 'Respondente da demonstração' }, ['huvela.self.use']), {
          admissionId: member.admissionId, answers: { b_role_clarity_1: 3 + (i % 3), b_enablement_1: 4, b_manager_1: 4 },
        });
      }
    });
    const [window] = await ctx.tx.select().from(climateJourneyWindow).where(and(eq(climateJourneyWindow.organizationId, ctx.organization.id),
      eq(climateJourneyWindow.seriesId, series.id), eq(climateJourneyWindow.startsOn, startsOn)));
    if (!window) throw new TypeError('Missing demo Journey Window');
    await at(ctx, endsOn, past => closeJourneyWindow(past, window.id));
    if (n === 2) await at(ctx, LocalDate.addMonths(endsOn, 3), past => closeJourneyWindow(past, window.id));
  }
}

export const demo = { seed };
