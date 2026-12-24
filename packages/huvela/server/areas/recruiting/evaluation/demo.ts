import type { DemoStory } from '../../../demo';
import { asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { Duration } from '../../../kernel/quantities';
import { Instant } from '../../../kernel/time';
import { PARTICIPATE, RECRUITING_CONFIGURE, RECRUITING_MANAGE, RECRUITING_VIEW } from '../configuration/kinds';
import { findOpening, liveCriteria, liveStages } from '../openings/openings';
import { publicationChecklist } from '../openings/publication';
import { bindInterviewKit, evaluationOf, interviewKits, recordInterviewOutcome, requestScorecards, saveInterviewKit, scheduleInterview, submitScorecard } from './index';

/** The quality analyst's open panel (one answer recorded, one still owed by the manager). */
export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    await asPersona(ctx, { story, persona: 'administrator', permissions: [PARTICIPATE, RECRUITING_CONFIGURE, RECRUITING_MANAGE, RECRUITING_VIEW] }, async (as) => {
      const openingId = story.id('recruiting:opening-quality');
      const { legalEntityId, version } = await findOpening(as, openingId);
      const { pack, checklistVersion } = await publicationChecklist(as, { legalEntityId });
      const checklist = { legalEntityId, pack, checklistVersion };
      const kits = await interviewKits(as, {});
      const quality = kits.find(kit => kit.name === 'Entrevista de qualidade' && kit.publication) ?? await saveInterviewKit(as, {
        name: 'Entrevista de qualidade',
        checklist,
        guidance: 'Peça um exemplo concreto e registre a evidência antes da recomendação.',
        questions: [{ kind: 'rating', text: 'Como conduziu a análise de causa raiz?', anchors: '1: não identificou a causa. 2: identificou com apoio. 3: identificou sem apoio. 4: validou a causa com evidências.' }],
      });
      if (!kits.some(kit => kit.name === 'Entrevista de produção')) await saveInterviewKit(as, {
        name: 'Entrevista de produção',
        checklist,
        questions: [{ kind: 'rating', text: 'Como reconheceu o risco no posto de trabalho?', anchors: '1: não reconheceu. 2: reconheceu com apoio. 3: reconheceu sem apoio. 4: propôs uma prevenção.' }],
      });
      const stages = (await liveStages(as, [openingId])).filter(stage => stage.kind === 'interview');
      const stage = stages.at(-1);
      if (!stage) return;
      const candidacyId = story.id('recruiting:candidacy-otavio-barreto');
      const detail = await evaluationOf(as, { candidacyId });
      if (detail.rounds.length > 0) return;
      const criterion = (await liveCriteria(as, [openingId])).find(item => item.name === 'Análise de causa raiz');
      if (!criterion) return;
      await bindInterviewKit(as, {
        id: openingId, stageId: stage.id, kitVersionId: quality.versionId, criteria: [{ questionId: 'q_1', criterionId: criterion.id }],
      }, { expectedVersion: version });
      const interviewer = story.relationship('relationship:quality-analyst').personId;
      const manager = story.persona('manager').personId;
      const administrator = story.persona('administrator').personId;
      const interview = await scheduleInterview(as, {
        candidacyId, stageId: stage.id, startsAt: Instant.minus(as.clock.now(), Duration.hours(48)), timeZone: 'America/Manaus',
        durationMinutes: 45, mode: 'video', link: 'https://interview.example/quality', interviewerPersonIds: [interviewer, manager, administrator],
      });
      await recordInterviewOutcome(as, { id: interview.id, outcome: 'held' }, { expectedVersion: interview.version });
      const round = await requestScorecards(as, { candidacyId, stageId: stage.id, interviewId: interview.id, kitId: quality.id, evaluatorPersonIds: [interviewer, manager, administrator], dueOn: story.date({ days: 3 }) });
      const first = round.requested.find(card => card.evaluatorPersonId === interviewer);
      if (first) await submitScorecard(as, { id: first.id, answers: { q_1: 3, recommendation: 'yes', comment: 'Explicou como verificou a causa com a equipe da produção.' }, onBehalf: { means: 'paper' } });
      await scheduleInterview(as, {
        candidacyId: story.id('recruiting:candidacy-fabiana-reis'), stageId: stages[0]?.id, startsAt: Instant.plus(as.clock.now(), Duration.hours(72)), timeZone: 'America/Manaus',
        durationMinutes: 30, mode: 'phone', interviewerPersonIds: [manager, story.persona('employee').personId],
      });
    });
  },
};
