/**
 * Whether the evidence given for a Task is really there, asked of the module that owns it (ADR 0007):
 *
 * - a confirmation: the owner's explicit confirmation is the evidence;
 * - a Document: one of the required type, about the Checklist's Person, with an issued version in
 *   force (`getDocument`, read as the person completing the Task), or the document request the
 *   area linked to the Task, fulfilled (`requestStatus`);
 * - a Questionnaire: the admission answered (`admissionStatus`), the Checklist's Person's own or
 *   the one linked to the Task;
 * - an Acceptance: the Acceptance request linked to the Task, accepted (`acceptanceStatus`);
 * - a record of a registered kind: whatever the owning module's check answers (`ports.ts`).
 *
 * A reference the module cannot vouch for itself (an Acceptance or document request says nothing
 * about whose it is) counts only when the area linked it to the Task (`linkEvidence`).
 */
import { acceptanceStatus, getDocument, requestStatus } from '../documents';
import { HuvelaError } from '../errors';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { admissionStatus } from '../questionnaire';
import type { Evidence, EvidenceRequirement } from './domain/checklist';
import { type EvidenceCheck, recordEvidenceCheck } from './ports';

export type { EvidenceCheck } from './ports';

const READY: EvidenceCheck = { ready: true };
const notReady = (rule: string): EvidenceCheck => ({ ready: false, rule });

/** Whether two references name the same record. */
export function sameReference(a: Evidence | null, b: Evidence | null): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'document':
      return b.kind === 'document' && (a.documentId ?? null) === (b.documentId ?? null) && (a.requestId ?? null) === (b.requestId ?? null);
    case 'questionnaire':
      return b.kind === 'questionnaire' && a.admissionId === b.admissionId;
    case 'acceptance':
      return b.kind === 'acceptance' && a.requestId === b.requestId;
    case 'record':
      return b.kind === 'record' && a.recordKind === b.recordKind && a.ref === b.ref;
    default:
      return false;
  }
}

/** Asks the owning module; a reference it does not know (or that the actor may not read) is `evidence_not_found`. */
async function ask<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  }
  catch (error) {
    if (HuvelaError.is(error, 'not_found') || HuvelaError.is(error, 'no_access') || HuvelaError.is(error, 'no_permission')) return null;
    throw error;
  }
}

/** The Checklist a piece of evidence is checked for, and the reference the area linked to the Task. */
export interface EvidenceContext {
  readonly personId: Id | null;
  readonly relationshipId?: Id | null;
  readonly subject?: { readonly kind: string; readonly id: Id };
  readonly expected: Evidence | null;
}

/**
 * Whether `evidence` (already of the required kind and shape, see `evidenceProblem`) is there.
 * `personId` is the Checklist's Person, `expected` the reference the area linked to the Task.
 */
export async function checkEvidence(
  ctx: OperationContext,
  requirement: EvidenceRequirement,
  evidence: Evidence,
  context: EvidenceContext,
): Promise<EvidenceCheck> {
  const linked = sameReference(evidence, context.expected);
  switch (evidence.kind) {
    case 'none':
    case 'confirmation':
      return READY;
    case 'document': {
      const { requestId, documentId } = evidence;
      if (requestId) {
        if (!linked) return notReady('evidence_not_linked');
        const request = await ask(() => requestStatus(ctx, { requestId }));
        if (!request) return notReady('evidence_not_found');
        return request.state === 'fulfilled' ? READY : notReady('evidence_not_ready');
      }
      if (!documentId) return notReady('evidence_reference_required');
      const found = await ask(() => getDocument(ctx, { id: documentId }));
      if (!found) return notReady('evidence_not_found');
      if (requirement.kind === 'document' && found.type !== requirement.documentType) return notReady('evidence_wrong_type');
      if (context.personId && found.personId !== context.personId) return notReady('evidence_other_person');
      return found.current ? READY : notReady('evidence_not_ready');
    }
    case 'questionnaire': {
      const { admissionId } = evidence;
      const admission = await ask(() => admissionStatus(ctx, { admissionId }));
      if (!admission) return notReady('evidence_not_found');
      if (!linked && admission.personId !== context.personId) return notReady('evidence_other_person');
      return admission.state === 'answered' ? READY : notReady('evidence_not_ready');
    }
    case 'acceptance': {
      if (!linked) return notReady('evidence_not_linked');
      const { requestId } = evidence;
      const status = await ask(() => acceptanceStatus(ctx, { requestId }));
      if (!status) return notReady('evidence_not_found');
      return status.state === 'accepted' ? READY : notReady('evidence_not_ready');
    }
    case 'record': {
      const check = recordEvidenceCheck(evidence.recordKind);
      const subject = context.subject;
      if (!check || !subject) return notReady('evidence_unsupported');
      const question = { ref: evidence.ref, personId: context.personId, relationshipId: context.relationshipId ?? null, subject };
      const answer = await ask(() => check(ctx, question));
      return answer ?? notReady('evidence_not_found');
    }
  }
}
