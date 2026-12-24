/**
 * A person's own upload outside any request (For me › My documents): the file becomes a new
 * Document of the person, left as a draft that waits for review by someone with
 * `huvela.documents.manage` (the same review a request's upload gets). It is the self rule only:
 * the signed-in user must be linked to a Person with an Employment Relationship, which gives the
 * Legal Entity. The Data Class follows the type, so a person never sets it: contracts and
 * certificates of work are `employment`, a medical certificate (the occupational exam) is
 * occupational health, a sick note is clinical, anything else is personal identity.
 *
 * The person may upload write-only: they see that the file was sent (`myDocuments`' `sent`), never
 * its content. An occupational-health upload waits for a staff member's clinical review before it
 * is issued (`clinical.ts`).
 */
import { type DataClass, linkedPersonOf } from '../access';
import { defineCommand } from '../http';
import type { Id } from '../ids';
import { people } from '../people-port';
import type { LocalDate } from '../time';
import { type DocumentView, auditStored, checkType, createDocument, readingDate, refuse, viewsOf } from './documents';
import type { DocumentFile } from './storage';

export interface SubmitOwnInput {
  readonly type: string;
  readonly file: DocumentFile;
  readonly title?: string | null;
  readonly expiresOn?: LocalDate | null;
  /** Default `false`. `true`: the person is told the file was sent and is never served it (a medical certificate). */
  readonly writeOnly?: boolean;
}

const CLASS_OF_TYPE: Readonly<Record<string, DataClass>> = {
  employment_contract: 'employment',
  contract_amendment: 'employment',
  training_certificate: 'employment',
  medical_certificate: 'health_occupational',
  sick_note: 'health_clinical',
};

/** The Data Class a person's own upload of this type is stored under. */
export const classOfOwnUpload = (type: string): DataClass => CLASS_OF_TYPE[type] ?? 'personal_identity';

/** Stores the viewer's own file as a draft Document for review. */
export const submitOwnDocument = defineCommand('documents.submitOwn', async (ctx, input: SubmitOwnInput): Promise<DocumentView> => {
  const personId: Id | null = await linkedPersonOf(ctx);
  if (personId === null) throw refuse('domain_rule_violated', 'not_linked');
  const [relationship] = await people(ctx).relationshipsOf(ctx, { personId, on: readingDate(ctx) });
  if (!relationship) throw refuse('domain_rule_violated', 'no_employment');
  await checkType(ctx, { type: input.type, legalEntityId: relationship.legalEntityId });
  const dataClass = classOfOwnUpload(input.type);
  const created = await createDocument(ctx, {
    type: input.type,
    anchors: { personId, relationshipId: relationship.relationshipId, legalEntityId: relationship.legalEntityId },
    dataClass,
    title: input.title ?? null,
    ...(input.expiresOn === undefined ? {} : { expiresOn: input.expiresOn }),
    file: input.file,
    issue: false,
    writeOnly: input.writeOnly ?? false,
    byOwner: true,
  });
  await auditStored(ctx, created, { byOwner: true });
  const [view] = await viewsOf(ctx, [created.document]);
  return view!;
});
