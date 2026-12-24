/**
 * Operation group `onboarding`'s part of the `journeys` area's demo, written through the group's
 * own write paths with ids derived from story keys (`journeys:…`):
 *
 * - The starter topics of attention points (the group's reference defaults).
 * - The developer who starts this week (remote): an open onboarding on the shipped template, with
 *   a Buddy from her team and a released First-day Brief. When the hiring group's part already
 *   opened her onboarding at formalization, that Journey is used; a proposed one is left alone.
 * - The operator on a 45 + 45 day trial contract, at day 35: an open onboarding on the shipped
 *   template (chosen over the Manaus plant's, which holds no Check-ins) with the 30-day Check-in held (notes from both sides and one attention point), the
 *   7-day Check-in never held (an overdue manager Task), and the Trial Review of the first term,
 *   which ends in nine days, so that its decision is due in six, with the manager's recommendation
 *   recorded and the Approval Case open for HR.
 *
 * Text a customer would type is in Brazilian Portuguese. A relationship the people area has not
 * seeded is skipped.
 */
import { and, desc, eq, ne } from 'drizzle-orm';
import { type DemoStory, asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { type JourneyRow, bindHolder, findJourney, startJourney } from '../engine/journeys';
import { journeysJourney, journeysTemplate, journeysTemplateVersion } from '../engine/schema';
import { ensureBrief, publishBrief, writeBrief } from './briefs';
import { checkInsOfJourney, holdAs } from './check-ins';
import { defaults } from './defaults';
import { BUDDY_ROLE } from './kinds';
import { openTrialReview, recommendAs } from './trial-reviews';

/** The version in force of the shipped onboarding template (the engine's reference default). */
async function shippedVersion(ctx: CommandContext): Promise<Id | null> {
  const [row] = await ctx.tx.select({ id: journeysTemplateVersion.id }).from(journeysTemplateVersion)
    .innerJoin(journeysTemplate, and(eq(journeysTemplate.organizationId, journeysTemplateVersion.organizationId), eq(journeysTemplate.id, journeysTemplateVersion.templateId)))
    .where(and(eq(journeysTemplate.organizationId, ctx.organization.id), eq(journeysTemplate.defaultKey, 'engine.template.onboarding')))
    .orderBy(desc(journeysTemplateVersion.number))
    .limit(1);
  return row?.id ?? null;
}

/** The relationship's onboarding opened by another part (hiring), or a new one on the shipped template. */
async function onboardingOf(ctx: CommandContext, story: DemoStory, input: { key: string; relationshipId: Id; start: LocalDate; versionId: Id }): Promise<JourneyRow | null> {
  const [existing] = await ctx.tx.select({ id: journeysJourney.id }).from(journeysJourney)
    .where(and(
      eq(journeysJourney.organizationId, ctx.organization.id),
      eq(journeysJourney.relationshipId, input.relationshipId),
      eq(journeysJourney.kind, 'onboarding'),
      ne(journeysJourney.state, 'cancelled'),
    ));
  if (existing) {
    const row = await findJourney(ctx, existing.id);
    return row.state === 'open' ? row : null;
  }
  const opened = await startJourney(ctx, {
    id: story.id(`journeys:journey-${input.key}`),
    kind: 'onboarding',
    relationshipId: input.relationshipId,
    trigger: { kind: 'manual', ref: `demo-${input.key}` },
    referenceDates: { start_date: input.start },
    templateVersionId: input.versionId,
  });
  return findJourney(ctx, opened.journeyId);
}

async function developer(ctx: CommandContext, story: DemoStory, versionId: Id): Promise<void> {
  const { id: relationshipId, start } = story.relationship(story.cases.preHire);
  const employment = await people(ctx).employment(ctx, { relationshipId });
  if (!employment) return;
  const journey = await onboardingOf(ctx, story, { key: 'onboarding-developer', relationshipId, start, versionId });
  if (!journey) return;
  const buddy = story.id('person:rafaela-lins');
  const after = await bindHolder(ctx, journey, { role: BUDDY_ROLE, personId: buddy });
  const brief = await ensureBrief(ctx, after);
  if (brief.releasedAt) return;
  const written = await writeBrief(ctx, after, brief, {
    arrivalTime: '09:00',
    timeZone: 'America/Sao_Paulo',
    link: 'https://meet.taruvel.example/boas-vindas-tecnologia',
    contactPersonId: story.id('person:fernanda-coutinho'),
    contactNote: 'A Fernanda abre a chamada e apresenta o time.',
    whatToBring: 'Documento com foto para o cadastro do acesso remoto. O notebook chega pelo correio na semana anterior.',
    agenda: '09:00 boas-vindas com a liderança\n10:30 configuração do notebook com o suporte\n14:00 conversa com a madrinha sobre o fluxo de trabalho do time',
    support: 'Suporte de TI: canal #suporte no chat interno ou ramal 4400.',
  });
  await publishBrief(ctx, after, written);
}

async function trialHire(ctx: CommandContext, story: DemoStory, versionId: Id): Promise<void> {
  const relationshipId = story.id('relationship:recent-hire-on-trial');
  const employment = await people(ctx).employment(ctx, { relationshipId });
  if (!employment) return;
  const journey = await onboardingOf(ctx, story, { key: 'onboarding-trial', relationshipId, start: story.date({ days: -35 }), versionId });
  if (!journey) return;
  await bindHolder(ctx, journey, { role: BUDDY_ROLE, personId: story.persona('employee').personId });
  // The production coordinator (the manager persona) holds the Check-in and recommends, so her
  // Tasks close by their records; over a fake people port the load's own context writes instead.
  const manager = await asPersona(ctx, { story, persona: 'manager', permissions: ['huvela.self.use', 'huvela.team.use', 'huvela.tasks.use'] }, async as => as) ?? ctx;
  const thirty = (await checkInsOfJourney(ctx, journey.id)).find(row => row.milestone === 30);
  if (thirty && thirty.state === 'scheduled') {
    const withNewcomer = await holdAs(ctx, {
      row: thirty,
      journey,
      as: 'subject',
      notes: 'Estou gostando da equipe. Ainda tenho dúvidas sobre a troca de turno e sobre quem procurar quando a linha para.',
      attentionPoints: [],
      heldOn: null,
    });
    await holdAs(manager, {
      row: withNewcomer,
      journey,
      as: 'manager',
      notes: 'Boa adaptação à linha 2. Combinamos acompanhar a troca de turno com a líder do dia por mais duas semanas.',
      attentionPoints: [{ topic: 'schedule', note: 'Acompanhar a passagem de turno com a líder do dia.', followUpOn: story.date({ days: 14 }) }],
      heldOn: story.date({ days: -4 }),
    });
  }
  const review = await openTrialReview(ctx, { id: story.id('journeys:trial-review-murilo-1'), relationshipId, termEnd: story.date({ days: 9 }), sequence: 1 });
  if (review.state === 'open') {
    await recommendAs(manager, review, {
      outcome: 'keep',
      note: 'Cumpre as rotinas da linha com segurança e boa relação com a equipe. Recomendo manter após o período de experiência.',
    });
  }
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    // The starter topics of attention points, installed here too so the story holds them where the
    // reference defaults were not registered (each insert is idempotent).
    for (const item of defaults.items) await item.insert(ctx);
    const versionId = await shippedVersion(ctx);
    if (!versionId) return;
    await developer(ctx, story, versionId);
    const intern = story.relationship(story.cases.preHireIntern);
    if (await people(ctx).employment(ctx, { relationshipId: intern.id })) {
      await onboardingOf(ctx, story, { key: 'onboarding-intern', relationshipId: intern.id, start: intern.start, versionId });
    }
    await trialHire(ctx, story, versionId);
  },
};
