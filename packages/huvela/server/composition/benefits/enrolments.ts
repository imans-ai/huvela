/**
 * Composition registration of operation group `enrolments` of the `benefits` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/benefits.ts`, in the group order.
 */
import { benefitJourneyActions, enrolmentKind, enrolmentRequestType } from '../../areas/benefits';
import { registerJourneyAction } from '../../areas/journeys/ports';
import { defineDesignationPurpose, registerDesignationPurpose } from '../../areas/people/ports';
import { registerRequestType } from '../../kernel/approvals';
import { subjectKinds } from '../../kernel/ids';

const benefitDesignationPurposes = ['health', 'childcare'].map(kind => defineDesignationPurpose({
  key: `benefits.${kind}`,
  labelKey: `huvela.benefits.designations.${kind}`,
  owner: 'benefits',
  fields: [],
  evidence: { required: true, dueDays: 0, periodicityMonths: null, documentTypes: [] },
  retentionMonths: null,
  relations: [],
}));

export function register(): void {
  subjectKinds.register(enrolmentKind, 'benefits');
  registerRequestType(enrolmentRequestType);
  for (const purpose of benefitDesignationPurposes) registerDesignationPurpose(purpose);
  for (const action of benefitJourneyActions) registerJourneyAction(action);
}
