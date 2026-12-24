export const controlOptions = ['elimination', 'substitution', 'engineering', 'administrative', 'protective_equipment'];
export const actionOrigins = ['occurrence', 'investigation', 'inspection', 'committee_meeting', 'psychosocial_assessment', 'technical_document_plan', 'authority_notice', 'audit'];

export function correctionDraft() {
  return { ownerPersonId: null as string | null, dueOn: '', controlLevel: 'engineering', verificationRequired: true, afterDays: '0' };
}

export type CorrectionDraft = ReturnType<typeof correctionDraft>;

export function correctionBody({ ownerPersonId, dueOn, controlLevel, verificationRequired, afterDays }: CorrectionDraft) {
  return { ownerPersonId, dueOn, controlLevel, verification: { required: verificationRequired, afterDays: Number(afterDays) } };
}

export function references(value: string) {
  return value.trim().split(/\s+/).filter(Boolean);
}
