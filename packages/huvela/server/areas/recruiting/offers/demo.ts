import { type DemoStory, asPersona } from '../../../demo';
import { decideCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { writeCandidacy, writePastHire } from '../candidacies/candidacies';
import { DEMO_TEMPLATES } from '../configuration/demo';
import { writeOpening } from '../openings/openings';
import { findRequisition, slotsOf, writeDraft, writeSubmission } from '../requisitions/requisitions';
import { writeLetter } from './letter';
import { offerKind } from './offers';
import { recruitingOffer, recruitingOfferRevision } from './schema';
import { shapeTerms } from './terms';

/** Historical acceptance for the shared developer. Journeys adopts the same seeded relationship. */
export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const hire = story.relationship(story.cases.preHire);
    const reqId = story.id('recruiting:requisition-developer');
    if (!hire.jobId || await findRequisition(ctx, reqId).catch(() => null)) return;
    const req = await writeDraft(ctx, {
      newId: reqId, requesterPersonId: null, title: 'Desenvolvedora de software', legalEntityId: hire.legalEntityId,
      establishmentId: hire.establishmentId, unitId: hire.unitId, jobId: hire.jobId, kind: 'new', slots: 1,
    }, null);
    const submitted = await writeSubmission(ctx, req);
    if (submitted.approvalCaseId) {
      const caseId = submitted.approvalCaseId;
      await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.self.use'] }, as => decideCase(as, { caseId, outcome: 'approved' }));
    }
    const authorized = await findRequisition(ctx, reqId);
    if (authorized.state !== 'authorised') return;
    const opening = await writeOpening(ctx, { newId: story.id('recruiting:opening-developer'), requisitionId: reqId,
      templateId: story.id(DEMO_TEMPLATES.specialist), leadPersonId: story.persona('hr_generalist').personId,
      members: [{ personId: story.persona('manager').personId, role: 'hiring_manager', lead: false }] });
    const row = await writeCandidacy(ctx, { openingId: opening.id, personId: hire.personId }, { trusted: true });
    await writePastHire(ctx, row, { relationshipId: hire.id, reason: 'Aceite da proposta registrado antes da migração.' });
    const [slot] = await slotsOf(ctx, [reqId]);
    if (!slot?.offerId) throw new Error('The developer’s historical offer did not consume its Slot');
    const offeredOn = LocalDate.addDays(hire.start, -14);
    const terms = await shapeTerms(ctx, authorized, slot, { amount: '7800.00', start: hire.start, expiresOn: LocalDate.addDays(hire.start, -7) }, offeredOn);
    const letterId = await writeLetter(ctx, slot.offerId, hire.personId, opening.title, terms);
    const [offer] = await ctx.tx.insert(recruitingOffer).values({ id: slot.offerId, organizationId: ctx.organization.id, candidacyId: row.id,
      slotId: slot.id, state: 'accepted', revision: 1, responseAt: ctx.clock.now(), responseMeans: 'historical', letterId,
      relationshipId: hire.id, hiringCaseId: story.id('journeys:hiring-developer') }).returning();
    const [revision] = await ctx.tx.insert(recruitingOfferRevision).values({ organizationId: ctx.organization.id, offerId: offer!.id, revision: 1, terms }).returning();
    await recordAuditEvent(ctx, { action: 'recruiting.offer.past_hire_recorded', subject: { kind: offerKind, id: offer!.id, personId: hire.personId, legalEntityId: hire.legalEntityId },
      changes: [{ table: recruitingOffer, id: offer!.id, fields: [recruitingOffer.state] }, { table: recruitingOfferRevision, id: revision!.id, fields: [recruitingOfferRevision.terms] }] });
  },
};
