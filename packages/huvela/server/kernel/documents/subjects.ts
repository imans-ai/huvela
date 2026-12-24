/**
 * Subject authorizers: a module that owns a kind of record (a Service Request, a
 * Candidacy, a Training Record) decides who may read the Documents attached to one of its records,
 * so an attachment inherits the restrictions of its record. A Data Class alone cannot say "a member
 * of this Desk", "not the subject when `subjectSees` is false" or "a recruiter of this Opening".
 *
 * For a Document whose subject kind has an authorizer, the authorizer is the whole decision: the
 * Document's own class and the reader's documents Grants play no part, and the person a Document is
 * about sees it only when the authorizer says so. Privacy still applies (restricted records are left
 * out of lists and a read of one is admitted with a reason). Subject kinds without an authorizer
 * are read as before, by the Document's class.
 *
 * Hidden: one check per distinct subject of a listing, never one per Document; the access-log entry
 * of an allowed read, under the owning module's rule (`<owner>.subject_authorizer`); a read link
 * issued only after the check.
 */
import { type SQL, and, desc, eq, inArray, isNull, notInArray, or } from 'drizzle-orm';
import { type QueryDescriptor, writeAccessLog } from '../audit';
import type { OperationContext } from '../http';
import { type Id, type SubjectKind, defineSubjectKind, subjectKinds } from '../ids';
import { document } from './schema';

/** What the reader is doing with the Documents of a record: opening one, listing them, or getting a read link. */
export type SubjectAction = 'read' | 'list' | 'download';

export type SubjectDecision = 'allowed' | 'denied';

/** The owning module's rule: may the reader of this context see Documents attached to this record? */
export type SubjectAuthorizer = (ctx: OperationContext, input: { readonly subjectId: Id; readonly documentId: Id; readonly action: SubjectAction }) => Promise<SubjectDecision> | SubjectDecision;

const authorizers = new Map<string, { check: SubjectAuthorizer; perDocument: boolean }>();

/**
 * Delegates read access to the Documents attached to records of a subject kind to the module that
 * owns the kind, from that module's composition file. A second authorizer for the same kind is
 * refused. Returns its unregistration, for tests.
 */
export function registerSubjectAuthorizer(subjectKind: SubjectKind | string, check: SubjectAuthorizer, options: { readonly perDocument?: boolean } = {}): () => void {
  const kind = defineSubjectKind(subjectKind);
  const existing = authorizers.get(kind);
  const perDocument = options.perDocument === true;
  if (existing && (existing.check !== check || existing.perDocument !== perDocument)) throw new TypeError(`Subject kind "${kind}" already has a subject authorizer`);
  const registration = existing ?? { check, perDocument };
  authorizers.set(kind, registration);
  return () => {
    if (authorizers.get(kind) === registration) authorizers.delete(kind);
  };
}

const delegatedKinds = (): SubjectKind[] => [...authorizers.keys()] as SubjectKind[];

/** Whether a Document's subject kind has an authorizer. */
export const isDelegated = (kind: string | null): boolean => kind !== null && authorizers.has(kind);

/** The condition of Documents read by their class: no subject, or a subject kind without an authorizer. */
export function notDelegated(): SQL | undefined {
  const kinds = delegatedKinds();
  if (kinds.length === 0) return undefined;
  return or(isNull(document.subjectKind), notInArray(document.subjectKind, kinds));
}

type DocumentRow = typeof document.$inferSelect;

interface DelegatedRead {
  readonly where: SQL | undefined;
  readonly action: SubjectAction;
  readonly describe?: QueryDescriptor;
}

/**
 * The Documents matching `where` whose subject kind has an authorizer and whose record the reader
 * may see, newest first, with the access-log entry of what was returned (a read link logs as a
 * download). The authorizer is asked once per distinct record.
 */
export async function readDelegated(ctx: OperationContext, input: DelegatedRead): Promise<DocumentRow[]> {
  const kinds = delegatedKinds();
  if (kinds.length === 0) return [];
  const rows = await ctx.tx.select().from(document)
    .where(and(eq(document.organizationId, ctx.organization.id), inArray(document.subjectKind, kinds), input.where))
    .orderBy(desc(document.createdAt));
  if (rows.length === 0) return [];
  const decisions = new Map<string, SubjectDecision>();
  for (const row of rows) {
    const key = subjectKey(row);
    if (decisions.has(key)) continue;
    const registration = authorizers.get(row.subjectKind!);
    decisions.set(key, registration ? await registration.check(ctx, { subjectId: row.subjectId!, documentId: row.id, action: input.action }) : 'denied');
  }
  const kept = rows.filter(row => decisions.get(subjectKey(row)) === 'allowed');
  await logRead(ctx, kept, input);
  return kept;
}

// Subject-wide unless the owner opts in to checking each file (otherwise never reuse a sibling's decision).
const subjectKey = (row: DocumentRow): string => authorizers.get(row.subjectKind!)?.perDocument ? row.id : `${row.subjectKind}:${row.subjectId}`;

/** One access-log entry per subject kind returned, allowed by the owning module's rule. */
async function logRead(ctx: OperationContext, rows: readonly DocumentRow[], input: DelegatedRead): Promise<void> {
  const byKind = new Map<SubjectKind, DocumentRow[]>();
  for (const row of rows) {
    const kind = row.subjectKind!;
    byKind.set(kind, [...(byKind.get(kind) ?? []), row]);
  }
  for (const [kind, group] of byKind) {
    await writeAccessLog(ctx, {
      allowedBy: { rule: `${subjectKinds.ownerOf(kind)}.subject_authorizer` },
      access: input.action === 'download' ? 'download' : 'read',
      dataClasses: [...new Set(group.map(row => row.dataClass))],
      subjects: {
        kind: 'document',
        ids: group.map(row => row.id),
        personIds: group.flatMap(row => (row.personId ? [row.personId] : [])),
        query: { subjectKind: kind, ...input.describe },
      },
    });
  }
}
