import { authorize, linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { Money } from '../../../kernel/quantities';
import { TimeZone, today } from '../../../kernel/time';
import { planAdhesionReference } from '../../pay';
import { continuationOffers } from '../continuation/continuation';
import { offerFor } from '../eligibility/eligibility';
import { myTransportAddress, transportDeclarations, transportOn } from '../transport/transport';
import { SELF, enrolmentKind, refuse } from '../shared';
import { prepareBenefitSignature, signedBenefitReference } from '../signatures';
import { enrolments, requestEnrolment } from './enrolments';

export const myBenefits = defineQuery('benefits.myBenefits', async (ctx, _input: Record<string, never>) => {
  const personId = await linkedPersonOf(ctx);
  if (!personId) return { relationships: [] };
  const date = today(ctx.clock, TimeZone.utc);
  const facts = await relationshipFacts(ctx, { on: date, personIds: [personId] });
  let address: Awaited<ReturnType<typeof myTransportAddress>> | undefined;
  const relationships = await Promise.all(facts.map(async ({ relationshipId, start, end }) => {
    const scope = { relationshipId, date, self: true };
    const plans = await offerFor(ctx, scope);
    const participation = await enrolments(ctx, scope);
    const [declaration] = (await transportDeclarations(ctx, scope)).filter(item => !!item.from && item.from <= date);
    const canDeclare = plans.some(({ plan }) => plan.regulatoryProfile === 'transport_voucher') && ctx.can('huvela.payroll_financial.read');
    if (canDeclare) address ??= await myTransportAddress(ctx);
    const continuations = (await continuationOffers(ctx, scope)).flatMap(row => row.state === 'offered' && row.optionUntil && row.optionUntil >= date
      ? [{ id: row.id, version: row.version, optionUntil: row.optionUntil, coverageUntil: row.coverageUntil ?? null }]
      : []);
    return { relationshipId, plans: plans.map(({ plan, eligible, quoteToken }) => {
      const row = participation.find(item => item.planId === plan.id);
      const transport = plan.kind === 'transport';
      const options = eligible && start <= date && (!end || end >= date) && !row && ['self_service', 'offer_required'].includes(plan.terms.mode)
        ? plan.terms.options.filter(option => transport
            ? plan.regulatoryProfile === 'transport_voucher' && declaration?.state === 'uses'
            && plan.terms.counting === 'planned_presential_days' && Money.parse(option.employee, plan.terms.currency).isZero()
            : plan.terms.counting === 'fixed_monthly' || Money.parse(option.employee, plan.terms.currency).isZero()).map(({ code, name }) => ({ code, name }))
        : [];
      return { id: plan.id, name: plan.name, eligible, participation: row && 'participation' in row ? row.participation : null, pending: row?.requestState === 'pending',
        enrolmentOffer: options.length ? { quoteToken, options } : null };
    }), date, canDeclare, transportAddress: canDeclare ? address ?? null : null,
    transport: declaration?.state ?? null, transportStale: !!declaration?.staleSince && declaration.staleSince <= date, continuations };
  }));
  return { relationships };
});

export const requestMyEnrolment = defineCommand('benefits.requestMyEnrolment', async (ctx, input: { relationshipId: Id; planId: Id; option: string; quoteToken: string }) => {
  const current = await myBenefits(ctx, {});
  const offer = current.relationships.find(item => item.relationshipId === input.relationshipId)?.plans.find(item => item.id === input.planId)?.enrolmentOffer;
  if (!offer || offer.quoteToken !== input.quoteToken || !offer.options.some(option => option.code === input.option)) throw refuse('version_conflict', 'offer_changed');
  const date = today(ctx.clock, TimeZone.utc);
  const [facts] = await relationshipFacts(ctx, { on: date, relationshipIds: [input.relationshipId] });
  if (!facts) throw refuse('not_found', 'relationship_not_found');
  await authorize(ctx, { capability: SELF, selfOnly: true, subject: {
    personId: facts.personId, relationshipId: facts.relationshipId, legalEntityId: facts.legalEntityId,
  }, classes: ['employment', 'payroll_financial'] });
  const [quoted] = await offerFor(ctx, { ...input, date, self: true });
  const terms = quoted?.plan.terms;
  const option = terms?.options.find(item => item.code === input.option);
  if (!terms || !option || quoted?.quoteToken !== input.quoteToken) throw refuse('version_conflict', 'offer_changed');
  const transport = quoted.plan.kind === 'transport';
  let acceptanceId: Id | undefined;
  if (transport || !Money.parse(option.employee, terms.currency).isZero()) {
    if (transport && (await transportOn(ctx, facts.relationshipId, date))?.state !== 'uses') throw refuse('domain_rule_violated', 'acceptance_required');
    const reference = planAdhesionReference({ relationshipId: input.relationshipId, planVersionId: terms.id, option: option.code,
      amount: option.employee, currency: terms.currency, validFrom: date, ...(transport ? { valuation: 'statutory_transport' as const } : {}) });
    acceptanceId = await signedBenefitReference(ctx, reference);
    if (!acceptanceId) {
      const pending = await prepareBenefitSignature(ctx, { relationshipId: facts.relationshipId, personId: facts.personId, reference,
        title: 'Plan adhesion / Adesão ao plano / Adhesión al plan',
        text: [`${quoted.plan.name} — ${option.name} — ${date}`, transport
          ? 'I authorize the statutory transport contribution / Autorizo o desconto legal de transporte / Autorizo el descuento legal de transporte'
          : `I authorize a monthly deduction / Autorizo um desconto mensal / Autorizo un descuento mensual: ${option.employee} ${terms.currency}`],
      });
      await recordAuditEvent(ctx, { action: 'benefits.enrolment.signature_requested', subject: { kind: enrolmentKind, id: pending.requestId,
        personId: facts.personId, employmentRelationshipId: facts.relationshipId, legalEntityId: facts.legalEntityId } });
      return { id: pending.requestId, version: undefined, state: 'pending_signature' as const };
    }
  }
  const saved = await requestEnrolment(ctx, { ...input, date, channel: 'self', acceptanceId });
  return { ...saved, state: 'saved' as const };
});
