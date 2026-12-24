/**
 * Composition registration of operation group `requirements` of the `safety` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/safety.ts`, in the group order.
 */
import { certificationStatus, raiseRetraining, registerRequirementSource } from '../../areas/learning';
import { exposureChanged, requirementsCheckAction, trainingRequirementSource } from '../../areas/safety';
import { registerRequirementEvidence, requirementEvidence, requirementsPack, type RequirementEvidence } from '../../areas/safety/ports';
import { registerJourneyAction } from '../../areas/journeys/ports';
import { registerPortImplementation } from '../../kernel/country';
import { implementPort } from '../../kernel/country/ports';
import { HuvelaError } from '../../kernel/errors';
import { subscribe } from '../../kernel/outbox';
import { LocalDate } from '../../kernel/time';
import { brSafetyRequirements } from '../../packs/br/safety';
import { generic } from '../../packs/generic';

type FindingState = Awaited<ReturnType<RequirementEvidence['certificationStatus']>> extends ReadonlyMap<string, infer State> ? State : never;

const learningEvidence: RequirementEvidence['certificationStatus'] = async (ctx, input) => {
  const found = await certificationStatus(ctx, input).catch((error: unknown) => {
    if (HuvelaError.is(error, 'no_access') || HuvelaError.is(error, 'no_permission') || HuvelaError.is(error, 'unsupported')) return [];
    throw error;
  });
  return new Map(found.map(({ certificationCode, status }): [string, FindingState] => {
    switch (status) {
      case 'met':
      case 'expiring': return [certificationCode, 'satisfied'];
      case 'overdue': return [certificationCode, 'overdue'];
      case 'due':
      case 'expired':
      case 'eventual_due':
      case 'suspended':
      case 'prerequisite_missing': return [certificationCode, 'required'];
      default: return [certificationCode, 'unknown'];
    }
  }));
};

export function register(): void {
  registerPortImplementation(brSafetyRequirements, implementPort(generic, requirementsPack, {
    equipmentTypes: [], rules: [],
    checkIssue: (item, day) => item.productExpiry && item.productExpiry < day ? 'expired_product' : 'valid',
  }));
  registerJourneyAction(requirementsCheckAction);
  registerRequirementSource(trainingRequirementSource);
  registerRequirementEvidence({ ...requirementEvidence(), certificationStatus: learningEvidence });
  subscribe(exposureChanged, {
    name: 'safety.retrainOnHazardChange',
    async handle(ctx, event) {
      const { relationshipId, effectiveDate: date, hazardSetChanged } = event.data;
      if (!hazardSetChanged) return;
      const required = await trainingRequirementSource.requirementsFor(ctx, { relationshipId, date });
      if (!required.length) return;
      const certificationCodes = [...new Set(required.map(({ certificationCode }) => certificationCode))];
      const evidence = await learningEvidence(ctx, { relationshipId, certificationCodes, date });
      for (const { certificationCode, due } of required) {
        if (evidence.get(certificationCode) !== 'satisfied') continue;
        // A missing holding already leaves a requirement open. Only replace evidence that
        // predates the exposure change, and let Learning own the dated retraining record.
        const held = await certificationStatus(ctx, { relationshipId, certificationCodes: [certificationCode], date: LocalDate.addDays(date, -1) });
        if (!held.some(({ status }) => status === 'met' || status === 'expiring')) continue;
        await raiseRetraining(ctx, {
          certificationCode, scope: { kind: 'relationship', id: relationshipId }, reason: 'activity_change',
          sourceRef: event.id, from: date, due: LocalDate.max(date, due),
        }, { idempotencyKey: `${event.id}:${certificationCode}` });
      }
    },
  });
}
