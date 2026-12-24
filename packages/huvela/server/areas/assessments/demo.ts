/**
 * The `assessments` area's share of the Grupo Taruvel story (ADR 0133), written through the entry
 * point:
 *
 * - The shipped instrument made available after a fictional translation review of `en` only,
 *   marked as demo (nobody has really reviewed a translation), so
 *   it is offered in English and nowhere else.
 * - Cláudia registered separately as a fictional assessment professional (council number in an
 *   obviously fictional pattern), who records a fictional classification for Brazil, marked as
 *   demo: "not a psychological test", with a reference that says it is the demo's and no legal
 *   position.
 * - Two people with results: the production operator (the employee persona) and the production
 *   coordinator (the manager persona) each accept the production campaign and take it; the
 *   operator shares with their manager and the coordinator shares with Cláudia for 90 days.
 *
 * The answers are fictional and spread around the middle of the scale; nothing here describes a
 * real person. Where the personas are not linked (a test that loads a few seeds), only the
 * catalogue steps run.
 */
import type { DemoSeed, DemoStory } from '../../demo';
import { asPersona } from '../../demo';
import { PERSONA_USER_PREFIX, grantAccess, listProfiles } from '../../kernel/access';
import type { CommandContext } from '../../kernel/http';
import { accept, complete, myApplications, notice, offer, start } from './applications';
import { insertShippedInstrument, instruments, makeAvailable, recordClassification, recordTranslationReview } from './catalogue';
import { ASSESSMENTS_APPLY, ASSESSMENTS_USE } from './kinds';
import { registerProfessional } from './professionals';
import { share } from './results';
import { SHIPPED_CODE, SHIPPED_DEFINITION } from './shipped';

const LOCALE = 'en';

/** Fictional answers to the 50 items: a pattern per Person, kept within 2 to 4 with a few 5s. */
function answersFor(pattern: readonly number[]): Record<string, number> {
  return Object.fromEntries(SHIPPED_DEFINITION.items.map((item, index) => [item.id, pattern[index % pattern.length]!]));
}

const OPERATOR_ANSWERS = answersFor([4, 2, 4, 3, 3, 2, 4, 2, 3, 3, 4]);
const COORDINATOR_ANSWERS = answersFor([3, 2, 5, 2, 4, 3, 4, 1, 4, 2, 3, 4, 2]);

async function takeIt(as: CommandContext, instrumentId: Parameters<typeof start>[1]['instrumentId'], answers: Record<string, number>) {
  const offered = (await myApplications(as, {})).find(row => row.state === 'offered');
  const shown = await notice(as, { instrumentId, locale: LOCALE, applicationId: offered?.id });
  const acceptance = { locale: LOCALE, notice: { hash: shown.hash, confirmed: true } };
  const application = offered ? await accept(as, { ...acceptance, applicationId: offered.id }) : await start(as, { ...acceptance, instrumentId });
  return complete(as, { applicationId: application.id, answers });
}

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  // The reference default, so the story loads where the defaults were not applied first (a test).
  await insertShippedInstrument(ctx);
  const shipped = (await instruments(ctx, {})).find(item => item.code === SHIPPED_CODE);
  if (!shipped) return;
  await recordTranslationReview(ctx, {
    instrumentId: shipped.id,
    locale: LOCALE,
    reviewers: ['Revisora Fictícia A (demo)', 'Revisor Fictício B (demo)'],
    reviewedOn: story.date({ months: -2 }),
    demo: true,
  });
  await makeAvailable(ctx, { id: shipped.id });

  const professional = story.persona('administrator');
  const profile = (await listProfiles(ctx, {})).find(row => row.key === 'assessments.professional');
  if (profile) await grantAccess(ctx, {
    profileId: profile.id, userId: `${PERSONA_USER_PREFIX}${professional.key}`,
    justification: 'A qualificação profissional é fictícia e exclusiva da demonstração.',
    reason: 'Acompanhar as aplicações da campanha piloto de produção.',
  });
  const registration = await registerProfessional(ctx, {
    id: story.id('assessments:professional:production'),
    personId: professional.personId,
    council: 'CRP',
    region: '00',
    number: '00000-DEMO',
    verifiedOn: story.date({ months: -2 }),
  });
  await asPersona(ctx, { story, persona: professional.key, permissions: [ASSESSMENTS_APPLY, ASSESSMENTS_USE] }, as => recordClassification(as, {
    instrumentId: shipped.id,
    country: 'BR',
    status: 'not_psychological_test',
    reference: 'Demonstração: classificação fictícia, sem valor legal / Demo: fictional classification, no legal position',
    demo: true,
  }));

  await offer(ctx, {
    id: story.id('assessments:campaign:production'), instrumentId: shipped.id, professionalId: registration.id,
    personIds: [story.persona('employee').personId, story.persona('manager').personId, story.relationship('relationship:operator-3').personId],
  });

  const operator = await asPersona(ctx, { story, persona: 'employee', permissions: [ASSESSMENTS_USE] }, async (as) => {
    const done = await takeIt(as, shipped.id, OPERATOR_ANSWERS);
    await share(as, { resultId: done.resultId, recipient: { kind: 'manager' }, days: 90 });
    return done;
  });
  if (operator === null) return;
  await asPersona(ctx, { story, persona: 'manager', permissions: [ASSESSMENTS_USE] }, async (as) => {
    const done = await takeIt(as, shipped.id, COORDINATOR_ANSWERS);
    await share(as, { resultId: done.resultId, recipient: { kind: 'person', personId: story.persona('administrator').personId }, days: 90 });
  });
}

export const demo: DemoSeed = {
  dependsOn: ['structure', 'access', 'org', 'people'],
  seed,
};
