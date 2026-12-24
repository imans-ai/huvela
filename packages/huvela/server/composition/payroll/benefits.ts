import { createHash } from 'node:crypto';
import { benefitContributionStream, benefitCreditStream, benefitLapseFacts, contributionDifferenceBasis, contributionFacts, contributionType, freezeContributions, frozenContributionReferences, inputFacts, registerContributionPaymentVerification, reportContributionAuthorityChange } from '../../areas/benefits';
import { authorisationChanged, elementsForPayroll } from '../../areas/pay';
import { defineInputSource, mappingOf, paidDeductionSets, registerBenefitDifferenceReview, registerFindingCheck, registerInputSource, registerLateInputEvidence } from '../../areas/payroll';
import { subscribe } from '../../kernel/outbox';
import { Money } from '../../kernel/quantities';

const reviewType = 'benefits.contribution_review';
const lapseType = 'benefits.lapsed_clause';

const source = defineInputSource({
  id: 'benefits',
  labelKey: 'huvela.benefits.payroll.source',
  factTypes: [
    { type: 'benefits.credit_order', labelKey: 'huvela.benefits.payroll.credit_order', unit: 'units', mapped: false },
    { type: contributionType, labelKey: 'huvela.benefits.payroll.employee_contribution', unit: 'amount', mapped: true, exactDeductionMapping: true },
    { type: reviewType, labelKey: 'huvela.benefits.payroll.employee_contribution', unit: 'none', mapped: false },
    { type: lapseType, labelKey: 'huvela.benefits.lapse.finding', unit: 'none', mapped: false },
  ],
  streams: [benefitCreditStream.name, benefitContributionStream.name],
  freeze: freezeContributions,
  readiness: async (_ctx, scope) => ({ state: scope.runKind === 'regular' ? 'ready' : 'not_applicable' }),
  async collect(ctx, scope, relationships) {
    const regular = scope.runKind === 'regular';
    const period = { from: scope.periodFrom, to: scope.periodTo };
    const request = { legalEntityId: scope.legalEntityId, period, relationshipIds: relationships.map(item => item.relationshipId) };
    const rows = regular ? await inputFacts(ctx, request) : [];
    const lapses = regular ? await benefitLapseFacts(ctx, request) : [];
    const contributions = regular ? await contributionFacts(ctx, request) : [];
    const mapping = contributions.length ? await mappingOf(ctx, scope.legalEntityId) : null;
    const deductions = [];
    for (const item of contributions) {
      const elementId = mapping?.resolve(contributionType, item.planId);
      if (!elementId) {
        deductions.push({ relationshipId: item.relationshipId, personId: item.personId, factType: contributionType, qualifier: item.planId, sourceRef: item.enrolmentId });
        continue;
      }
      const first = (await elementsForPayroll(ctx, { legalEntityId: scope.legalEntityId, elementIds: [elementId], date: period.from })).elements.get(elementId);
      const last = (await elementsForPayroll(ctx, { legalEntityId: scope.legalEntityId, elementIds: [elementId], date: period.to })).elements.get(elementId);
      const classificationId = first?.classification && typeof first.classification === 'object' && first.classification.state === 'approved' ? first.classification.id : null;
      if (first?.kind !== 'deduction' || last?.kind !== 'deduction' || first.archived || last.archived
        || (first.classification === 'not_applicable'
          ? last.classification !== 'not_applicable'
          : !classificationId || typeof last.classification !== 'object' || last.classification?.id !== classificationId || last.classification.state !== 'approved')) {
        deductions.push({ relationshipId: item.relationshipId, personId: item.personId, factType: reviewType, qualifier: item.planId,
          sourceRef: item.enrolmentId, detail: { elementId, classificationId, reason: 'classification' } });
        continue;
      }
      deductions.push({ relationshipId: item.relationshipId, personId: item.personId, factType: contributionType, qualifier: item.planId,
        from: period.from, to: period.to, unit: 'amount', amount: item.amount, currency: item.currency, sourceRef: item.enrolmentId,
        detail: { elementId, derivation: { kind: 'benefit_contribution', planVersionId: item.planVersionId, authorisationId: item.authorisationId, classificationId,
          ...(item.transport ? { transport: item.transport } : {}) } } });
    }
    return {
      facts: [...rows.map(({ relationshipId, personId, value, snapshotId }) => ({
        relationshipId, personId, factType: 'benefits.credit_order', from: scope.periodFrom, to: scope.periodTo,
        quantity: String(value.quantity), unit: 'units', sourceRef: snapshotId, detail: { planVersionId: value.versionId },
      })), ...deductions, ...lapses.map(row => ({ ...row, factType: lapseType }))],
      readings: [],
      watches: regular ? relationships.flatMap(({ relationshipId }) => [benefitCreditStream.name, benefitContributionStream.name].map(stream => ({ stream, subjectId: relationshipId }))) : [],
      revision: createHash('sha256').update(JSON.stringify([rows.map(row => row.snapshotId), deductions, lapses])).digest('hex'),
    };
  },
});

export function register(): void {
  registerContributionPaymentVerification(paidDeductionSets);
  registerLateInputEvidence('benefits', [benefitContributionStream.name], frozenContributionReferences);
  registerBenefitDifferenceReview(async (ctx, input) => {
    if (!/^-?\d{1,14}(?:\.\d{1,6})?$/.test(input.amount)) return null;
    const basis = await contributionDifferenceBasis(ctx, input);
    if (!basis) return null;
    const { snapshot, enrolmentId, planId } = basis;
    const old = Money.parse(snapshot.amount, snapshot.currency);
    const difference = Money.parse(input.amount, snapshot.currency);
    if (difference.isZero()) return null;
    const paid = await paidDeductionSets(ctx, { ...input, source: 'benefits', factType: contributionType,
      sourceRef: enrolmentId, setIds: [snapshot.inputSetId] });
    if (!paid.has(snapshot.inputSetId)) return null;
    let authorisationId = null;
    if (difference.compare(Money.zero(snapshot.currency)) < 0) {
      if (old.plus(difference).compare(Money.zero(snapshot.currency)) < 0) return null;
    }
    else {
      const corrected = (await contributionFacts(ctx, { legalEntityId: input.legalEntityId, relationshipIds: [input.relationshipId],
        period: { from: snapshot.periodFrom, to: snapshot.periodTo } })).find(row => row.enrolmentId === enrolmentId);
      if (!corrected || corrected.currency !== snapshot.currency || Money.parse(corrected.amount, corrected.currency).compare(old.plus(difference)) !== 0) return null;
      authorisationId = corrected.authorisationId;
    }
    const elementId = (await mappingOf(ctx, input.legalEntityId)).resolve(contributionType, planId);
    if (!elementId) return null;
    const at = async (date: typeof input.targetFrom) => (await elementsForPayroll(ctx, { legalEntityId: input.legalEntityId, elementIds: [elementId], date })).elements.get(elementId);
    const classification = (element: Awaited<ReturnType<typeof at>>) => {
      if (element?.kind !== 'deduction' || element.archived) return undefined;
      if (element.classification === 'not_applicable') return null;
      return element.classification?.state === 'approved' ? element.classification.id : undefined;
    };
    const classificationId = classification(await at(input.targetFrom));
    if (classificationId === undefined || classificationId !== classification(await at(input.targetTo))) return null;
    return { snapshotId: input.snapshotId, amount: input.amount, currency: snapshot.currency, elementId, classificationId, authorisationId };
  });
  registerInputSource(source);
  subscribe(authorisationChanged, { name: 'benefits.recheckContributionAuthority', async handle(ctx, { data }) {
    if (data.state !== 'active') await reportContributionAuthorityChange(ctx, data);
  } });
  registerFindingCheck({ id: 'benefits.contribution_review', labelKey: 'huvela.payroll.run.finding.classification_not_approved', phase: 'before_handoff',
    severity: 'block', waivable: false,
    evaluate: (_ctx, { facts }) => facts.filter(fact => fact.factType === reviewType).map(fact => ({
      key: `${reviewType}:${fact.relationshipId}:${fact.qualifier}`, relationshipId: fact.relationshipId, personId: fact.personId,
      params: { element: String(fact.detail.elementId) }, fingerprint: JSON.stringify(fact.detail),
    })) });
  registerFindingCheck({ id: lapseType, labelKey: 'huvela.benefits.lapse.finding', phase: 'before_handoff', severity: 'block', waivable: true,
    evaluate: (_ctx, { facts }) => facts.filter(fact => fact.factType === lapseType).map(fact => ({
      key: `${lapseType}:${fact.relationshipId}:${fact.sourceRef}`, relationshipId: fact.relationshipId, personId: fact.personId,
      params: {}, fingerprint: JSON.stringify(fact.detail),
    })) });
}
