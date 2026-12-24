/**
 * The Documents a Movement generates and the Acceptances it waits for (ADR 0015 item 4).
 *
 * A hire generates the employment contract; a Movement that changes the contract terms, or whose
 * pack review asks for an Acceptance, generates a contract amendment; a document type the review
 * requires is generated too when the Organization has a template of it. Each is generated from the
 * Organization's published template of that type (HTML, the baseline), linked to the Movement as
 * its subject. The engine acts for the Organization: whoever decides the case needs no document
 * Permission of their own. No template, no document: the proposal warns, and the Movement page says
 * so.
 *
 * The Acceptances the review asks for are requested from the person on the generated Document (a
 * Document of the Acceptance's code first, else the contract or amendment). A blocking one keeps
 * the Movement `pending` until it is given; a non-blocking one is asked and the Movement applies. A
 * blocking one that cannot be asked (no Document to accept: no template, or a level only a
 * Signature Provider collects) is never skipped (a Movement that waits for an Acceptance stays
 * `pending`, and whether a missing signature blocks is the pack's answer): the Movement waits until
 * HR stores the document about the Movement and asks for the Acceptance on it, or withdraws it. A
 * non-blocking one that cannot be asked lets the Movement apply, as the pack says.
 */
import {
  type DocumentView, type SubjectAcceptance, acceptancesFor, defineMergeField, generateDocumentFor, requestAcceptanceFor, templatesOfType, withdrawAcceptanceFor,
} from '../../../../kernel/documents';
import { HuvelaError } from '../../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { MovementFinding, MovementSubject } from '../../relationships/core/movements';
import { type MovementReview, factGroup } from '../../relationships/core/ports';
import { movementKind } from '../../relationships/core/kinds';
import type { MovementRow } from './rows';

export const CONTRACT_DOCUMENT = 'employment_contract';
export const AMENDMENT_DOCUMENT = 'contract_amendment';

/** The Merge Fields a Movement fills when it generates a Document; the template names the ones it uses. */
export const movementMergeFields = [
  defineMergeField({ key: 'movement.type', labelKey: 'huvela.people.movements_engine.merge_fields.type', dataClass: 'employment' }),
  defineMergeField({ key: 'movement.effective_date', labelKey: 'huvela.people.movements_engine.merge_fields.effective_date', dataClass: 'employment' }),
  defineMergeField({ key: 'movement.reason', labelKey: 'huvela.people.movements_engine.merge_fields.reason', dataClass: 'employment' }),
  defineMergeField({ key: 'movement.changes', labelKey: 'huvela.people.movements_engine.merge_fields.changes', dataClass: 'employment' }),
];

/** The document types a Movement generates, in order. */
export function documentTypesFor(movement: Pick<MovementRow, 'type' | 'changes'>, review: MovementReview | null): string[] {
  const types: string[] = [];
  const changes = movement.changes as Readonly<Record<string, unknown>>;
  if (movement.type === 'hire') types.push(CONTRACT_DOCUMENT);
  else if (changes.contract_terms !== undefined || (review?.acceptances.length ?? 0) > 0) types.push(AMENDMENT_DOCUMENT);
  for (const item of review?.documents ?? []) {
    if (!types.includes(item.type)) types.push(item.type);
  }
  return types;
}

/** A plain-text line per changed field, for `movement.changes`: "<group>: <field> = <value>". */
function changesText(movement: Pick<MovementRow, 'changes'>): string {
  const changes = movement.changes as Readonly<Record<string, unknown>>;
  const lines: string[] = [];
  for (const [code, value] of Object.entries(changes)) {
    const group = factGroup(code);
    if (!group || value === null || value === undefined) continue;
    for (const entry of group.preview(null, value)) {
      if (entry.after === null || entry.after === undefined || entry.after === '') continue;
      lines.push(`${code}: ${entry.field} = ${typeof entry.after === 'object' ? JSON.stringify(entry.after) : String(entry.after)}`);
    }
  }
  return lines.join('\n');
}

function valuesFor(movement: MovementRow, fields: readonly string[]): Record<string, string> {
  const all: Record<string, string> = {
    'movement.type': movement.type,
    'movement.effective_date': movement.effectiveDate,
    'movement.reason': movement.reasonCode ?? '',
    'movement.changes': changesText(movement),
  };
  return Object.fromEntries(Object.entries(all).filter(([key]) => fields.includes(key)));
}

/**
 * Generates the Movement's Documents from the Organization's templates, for the Organization (no
 * document Permission of the decider is asked); returns those generated.
 */
export async function generateMovementDocuments(ctx: CommandContext, movement: MovementRow, subject: MovementSubject): Promise<DocumentView[]> {
  const generated: DocumentView[] = [];
  for (const type of documentTypesFor(movement, movement.review)) {
    const [template] = await templatesOfType(ctx, { type });
    if (!template) continue;
    generated.push(await generateDocumentFor(ctx, {
      templateId: template.templateId,
      templateVersionId: template.versionId,
      relationshipId: subject.id,
      personId: subject.personId,
      legalEntityId: subject.legalEntityId,
      values: valuesFor(movement, template.fields),
      subject: { kind: movementKind, id: movement.id },
    }));
  }
  return generated;
}

/** The Acceptance requests a Movement made, oldest first. */
export const acceptancesOf = (ctx: OperationContext, movementId: Id): Promise<SubjectAcceptance[]> => acceptancesFor(ctx, { subject: { kind: movementKind, id: movementId } });

/** The Document types a required Acceptance may be given on, in the order the engine tries them. */
const acceptedOn = (code: string, type: MovementRow['type']) => [code, type === 'hire' ? CONTRACT_DOCUMENT : AMENDMENT_DOCUMENT];

/**
 * The Acceptances a proposal's review requires that the engine could not ask for once the case is
 * approved, because no published template produces a Document to accept them on (and none was
 * asked about the Movement already): a warning each, saying whether the Movement will wait for it
 * (blocking) or apply without it. Writes nothing.
 */
export async function acceptanceFindings(
  ctx: OperationContext,
  movement: { readonly id: Id | null; readonly type: MovementRow['type']; readonly review: MovementReview | null },
): Promise<MovementFinding[]> {
  const required = movement.review?.acceptances ?? [];
  if (required.length === 0) return [];
  const asked = movement.id ? await acceptancesOf(ctx, movement.id) : [];
  if (asked.some(item => item.state === 'pending' || item.state === 'accepted')) return [];
  const findings: MovementFinding[] = [];
  const available = new Map<string, boolean>();
  for (const item of required) {
    let found = false;
    for (const type of acceptedOn(item.code, movement.type)) {
      if (!available.has(type)) available.set(type, (await templatesOfType(ctx, { type })).length > 0);
      if (available.get(type)) found = true;
    }
    if (found) continue;
    findings.push({
      severity: 'warning',
      group: 'review',
      field: [],
      labelKey: `huvela.people.movements_engine.review.${item.blocking ? 'acceptance_will_wait' : 'acceptance_not_asked'}`,
    });
  }
  return findings;
}

/**
 * Asks the person for the Acceptances the review requires, once each, on the generated Document
 * that fits, for the Organization. Returns whether the Movement must wait (a blocking one is
 * pending, or cannot be asked) and the codes of those that could not be asked (`missing`).
 */
export async function requestMovementAcceptances(
  ctx: CommandContext,
  movement: MovementRow,
  subject: MovementSubject,
  documents: readonly DocumentView[],
): Promise<{ waiting: boolean; missing: readonly string[] }> {
  const asked = await acceptancesOf(ctx, movement.id);
  const missing: string[] = [];
  let waiting = false;
  for (const required of movement.review?.acceptances ?? []) {
    const document = documents.find(item => item.type === required.code) ?? documents.find(item => item.type === AMENDMENT_DOCUMENT || item.type === CONTRACT_DOCUMENT);
    if (!document) {
      // An Acceptance already asked about the Movement on a Document of its own (an amendment
      // uploaded rather than generated) is the one it waits for.
      const earlier = asked.find(item => item.state === 'pending' || item.state === 'accepted');
      if (!earlier) {
        missing.push(required.code);
        if (required.blocking) waiting = true;
      }
      else if (required.blocking && earlier.state === 'pending') waiting = true;
      continue;
    }
    const existing = asked.find(item => item.documentId === document.id);
    const state = existing?.state ?? (await askable(() => requestAcceptanceFor(ctx, {
      documentId: document.id,
      personId: subject.personId,
      relationshipId: subject.id,
      subject: { kind: movementKind, id: movement.id },
    })))?.state ?? null;
    if (state === null) {
      missing.push(required.code);
      if (required.blocking) waiting = true;
    }
    else if (required.blocking && state === 'pending') waiting = true;
  }
  return { waiting, missing };
}

/** A request the documents kernel cannot make (a level only a Signature Provider collects, with none registered): `null`. */
async function askable<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return null;
    throw error;
  }
}

/**
 * Whether the Movement still waits for a blocking Acceptance: one asked is pending, or none was
 * ever given (it could not be asked, and HR has not asked for it on a document of its own yet).
 */
export async function waitingForAcceptance(ctx: OperationContext, movement: MovementRow): Promise<boolean> {
  if (!(movement.review?.acceptances ?? []).some(item => item.blocking)) return false;
  const asked = await acceptancesOf(ctx, movement.id);
  return asked.some(item => item.state === 'pending') || !asked.some(item => item.state === 'accepted');
}

/**
 * The blocking Acceptances an approved Movement waits for that were never asked (no Document to
 * accept): what its page tells HR to do. Empty once any was asked about the Movement.
 */
export async function unaskedAcceptances(ctx: OperationContext, movement: MovementRow): Promise<{ code: string; labelKey: string }[]> {
  const blocking = (movement.review?.acceptances ?? []).filter(item => item.blocking);
  if (blocking.length === 0) return [];
  const asked = await acceptancesOf(ctx, movement.id);
  if (asked.some(item => item.state === 'pending' || item.state === 'accepted')) return [];
  return blocking.map(item => ({ code: item.code, labelKey: item.labelKey }));
}

/** Withdraws what the Movement still asks of the person, when it will not be applied. */
export async function withdrawMovementAcceptances(ctx: CommandContext, movementId: Id, reason: string): Promise<void> {
  for (const item of await acceptancesOf(ctx, movementId)) {
    if (item.state === 'pending') await withdrawAcceptanceFor(ctx, { requestId: item.requestId, reason });
  }
}
