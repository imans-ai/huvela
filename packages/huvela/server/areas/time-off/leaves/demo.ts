/**
 * Operation group `leaves`'s part of the `time-off` area's demo (the leaves already in the story),
 * on top of the three absences the `absences` part recorded with the story's ids. Written through
 * the group's own write paths (the demo runs without a Grant, as the absences part does):
 *
 * - Cleide Arruda (`operator-on-sick-leave`): sickness A−10 to A+20, the Benefit Case `to_request`
 *   (day 16 is A+5), and the certificate she sent from her phone, awaiting review.
 * - Hélio Monteverde (`maintenance-coordinator`): sickness A−25 to A+35, the certificate accepted,
 *   the benefit requested and granted from day 16; the return exam follows from the formalities
 *   part.
 * - Beatriz Fontes (`marketing-analyst-on-leave`): the pregnancy notice HR recorded months before,
 *   the maternity leave from the birth at A−40 for the pack's 120 days, the pregnancy protection
 *   window closed five months after the birth and confirmed.
 * - Anderson Wolff (`forklift-operator`): a back pain recorded as a sickness from A−70 to A−58 with
 *   its certificate accepted, later found work-related: corrected to the pack's work accident type
 *   (a Recognised Nexus, published once) with the Occurrence Reference of the occupational-disease
 *   occurrence `safety` opened for it (story id `safety:occurrence:anderson-back-strain`, opaque
 *   here). The retention clock of his certificate, started when the sickness ended, is resumed: an
 *   accident's certificate goes with the Accident Report.
 *
 * No diagnosis, no registration or benefit number in a realistic format, no file: the certificates
 * carry an invented clinic's name only. Text HR would have typed is in Brazilian Portuguese.
 */
import { eq } from 'drizzle-orm';
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { timeOffAbsence } from '../absences/schema';
import { correctForArea, recordForArea } from '../absences/system-writes';
import { applyBenefitStep } from './benefits';
import { insertCertificate } from './certificates';
import { leaveContext } from './core';
import { attachParental, parentalPlanOf } from './parental';
import { writePregnancyNotice } from './protection';
import { benefitCaseOf, syncSicknessCase } from './sickness';

const CLINIC = 'Clínica Bem-Estar do Bairro (fictícia)';

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  // The absences part leaves out a leave whose relationship the people port does not know (the runner's bare test context).
  const recorded = new Set((await ctx.tx.select({ id: timeOffAbsence.id }).from(timeOffAbsence).where(eq(timeOffAbsence.organizationId, ctx.organization.id))).map(row => row.id));
  const absence = (key: string) => story.absences.find(item => item.key === key && recorded.has(item.id)) ?? null;

  const cleide = absence('absence:cleide-sick');
  if (cleide) {
    const context = await leaveContext(ctx, cleide.id, { lock: true });
    await syncSicknessCase(ctx, context);
    await insertCertificate(ctx, {
      personId: context.absence.personId,
      relationshipId: context.absence.relationshipId,
      legalEntityId: context.absence.legalEntityId,
      absenceId: cleide.id,
      submittedBy: 'self',
      documentId: null,
      issuedOn: cleide.from,
      daysRecommended: LocalDate.daysBetween(cleide.from, cleide.to) + 1,
      periodFrom: cleide.from,
      periodTo: cleide.to,
      issuerName: CLINIC,
    });
  }

  const helio = absence('absence:helio-sick');
  if (helio) {
    const context = await leaveContext(ctx, helio.id, { lock: true });
    await insertCertificate(ctx, {
      personId: context.absence.personId,
      relationshipId: context.absence.relationshipId,
      legalEntityId: context.absence.legalEntityId,
      absenceId: helio.id,
      submittedBy: 'hr',
      documentId: null,
      issuedOn: helio.from,
      daysRecommended: LocalDate.daysBetween(helio.from, helio.to) + 1,
      periodFrom: helio.from,
      periodTo: helio.to,
      issuerName: CLINIC,
      reviewed: 'accepted',
    });
    await syncSicknessCase(ctx, context);
    const opened = await benefitCaseOf(ctx, helio.id);
    if (opened && opened.dueFrom !== null) {
      const requested = await applyBenefitStep(ctx, await leaveContext(ctx, helio.id, { lock: true }), opened, {
        benefitCaseId: opened.id,
        state: 'requested',
        requestedOn: opened.dueFrom,
        note: 'Requerimento feito pelo próprio colaborador com os dados enviados pelo DP.',
      });
      const current = await benefitCaseOf(ctx, helio.id);
      if (current && requested.state === 'requested') {
        await applyBenefitStep(ctx, await leaveContext(ctx, helio.id, { lock: true }), current, {
          benefitCaseId: current.id,
          state: 'granted',
          decidedOn: LocalDate.addDays(opened.dueFrom, 7),
          grantedFrom: opened.dueFrom,
        });
      }
    }
  }

  const beatriz = absence('absence:beatriz-maternity');
  if (beatriz) {
    const context = await leaveContext(ctx, beatriz.id, { lock: true });
    const facts = { relationshipId: context.absence.relationshipId, personId: context.absence.personId, legalEntityId: context.absence.legalEntityId };
    await writePregnancyNotice(ctx, {
      facts,
      entity: context.entity,
      confirmedOn: LocalDate.addDays(beatriz.from, -220),
      expectedOn: beatriz.from,
      note: 'Comunicação entregue pela colaboradora ao DP.',
      source: 'hr',
    });
    const input = {
      relationshipId: context.absence.relationshipId,
      event: 'birth' as const,
      role: 'birth_parent' as const,
      expectedOn: beatriz.from,
      eventOn: beatriz.from,
      leaveStart: beatriz.from,
      extensionRequested: false,
    };
    const plan = await parentalPlanOf(ctx, input);
    if (!plan.issues.some(issue => issue.level === 'error')) await attachParental(ctx, context, input, plan, null);
  }

  await recognisedNexus(ctx, story);
}

/** Anderson's sickness found work-related (see the file comment); left out when the people port does not know him. */
async function recognisedNexus(ctx: CommandContext, story: DemoStory): Promise<void> {
  const relationship = story.relationship('relationship:forklift-operator');
  if (!(await people(ctx).employment(ctx, { relationshipId: relationship.id }))) return;
  const from = LocalDate.addDays(story.anchor, -70);
  const to = LocalDate.addDays(story.anchor, -58);
  const sickness = await recordForArea(ctx, {
    id: story.id('time-off:absence:anderson-back-strain'),
    relationshipId: relationship.id,
    typeCode: 'br.sickness',
    startsOn: from,
    endsOn: to,
    expectedEnd: to,
    origin: 'hr',
  });
  await insertCertificate(ctx, {
    personId: sickness.personId,
    relationshipId: sickness.relationshipId,
    legalEntityId: sickness.legalEntityId,
    absenceId: sickness.id,
    submittedBy: 'hr',
    documentId: null,
    issuedOn: from,
    daysRecommended: LocalDate.daysBetween(from, to) + 1,
    periodFrom: from,
    periodTo: to,
    issuerName: CLINIC,
    reviewed: 'accepted',
  });
  await correctForArea(ctx, {
    absenceId: sickness.id,
    typeCode: 'br.work_accident',
    reason: 'Nexo com o trabalho reconhecido pela perícia; a ocorrência foi aberta pela segurança do trabalho.',
    occurrenceRef: { kind: 'occurrence', id: story.id('safety:occurrence:anderson-back-strain') },
  });
}

export const demo = { seed };
