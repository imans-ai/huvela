import { recordAuditEvent } from '../../../kernel/audit';
import { defineMergeField, generateDocumentFor, previewDocumentFor, type TemplateRenderPolicy } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, commandSavepoint, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { defineNumberSeries, nextNumber } from '../../../kernel/numbering';
import { publish } from '../../../kernel/outbox';
import { getLegalEntity } from '../../../kernel/structure';
import { Instant, LocalDate } from '../../../kernel/time';
import { dataLocale } from '../offer/catalog';
import { findVersion } from '../offer/desk-services';
import { LABEL_LOCALES, type LabelLocale } from '../offer/domain/catalog';
import type { ServiceTerms } from '../offer/domain/desk-service';
import { SERVICES_CONFIGURE } from '../offer/kinds';
import { auditSubject, postMessage } from './common';
import { may } from './domain/lifecycle';
import { noPermission, refuse } from './errors';
import { documentIssued } from './events';
import { act, reached } from './handling';
import { requestKind } from './kinds';
import { type RequestRow, servicesIssuedLetter, servicesLetterIssuer, servicesMessage } from './schema';
import { and, eq } from 'drizzle-orm';

const numberField = 'request.document_number';
const choicePrefix = 'request.choice.';
const series = defineNumberSeries({ code: 'services.letter', scope: ['year'], format: 'HR-{year}/{seq:6}' });
const key = 'huvela.services.letters';

export const letterFields = [
  ['request.protocol', 'protocol'], ['request.submitted_on', 'submitted_on'], [`${choicePrefix}*`, 'choice'],
  [numberField, 'document_number'], ['issuer.name', 'issuer_name'], ['issuer.tax_id', 'issuer_tax_id'],
  ['signatory.name', 'signatory_name'], ['signatory.title', 'signatory_title'],
].map(([field, label]) => defineMergeField({ key: field!, labelKey: `${key}.fields.${label}`, dataClass: 'directory' }));

export interface IssuedLetterView {
  readonly requestId: Id;
  readonly number: string;
  readonly documentId: Id;
  readonly versionId: Id;
}

export interface IssueDocumentInput {
  readonly requestId: Id;
  readonly templateVersionId: Id;
  readonly preview?: boolean;
}

export interface LetterIssuerInput {
  readonly legalEntityId: Id;
  readonly locale: LabelLocale;
  readonly name: string;
  readonly title: string;
}

const issuerTable = servicesLetterIssuer;
const issuerWhere = (ctx: CommandContext, id: Id) => and(eq(issuerTable.organizationId, ctx.organization.id), eq(issuerTable.legalEntityId, id));

/** The printed signatory and data locale of an issuer. This is not a signature. */
export const setLetterIssuer = defineCommand('services.setLetterIssuer', async (ctx, input: LetterIssuerInput): Promise<{ readonly version: number }> => {
  if (!ctx.can(SERVICES_CONFIGURE)) throw noPermission(SERVICES_CONFIGURE);
  const name = input.name.trim();
  const title = input.title.trim();
  if (!name || name.length > 200 || !title || title.length > 200 || !LABEL_LOCALES.includes(input.locale)) throw refuse('invalid_input', 'letter_issuer_invalid');
  await getLegalEntity(ctx, { id: input.legalEntityId });
  const where = issuerWhere(ctx, input.legalEntityId);
  const [before] = await ctx.tx.select().from(issuerTable).where(where).for('update');
  ctx.expectVersion(before?.version ?? 0);
  const values = { name, title, locale: input.locale };
  const [row] = before
    ? await ctx.tx.update(issuerTable).set({ ...values, version: before.version + 1 }).where(where).returning()
    : await ctx.tx.insert(issuerTable).values({ ...values, organizationId: ctx.organization.id, legalEntityId: input.legalEntityId }).returning();
  await recordAuditEvent(ctx, {
    action: 'services.letter_issuer.configured', subject: { kind: 'legal_entity', id: input.legalEntityId, legalEntityId: input.legalEntityId },
    changes: [{ table: issuerTable, id: row!.id, fields: [issuerTable.name, issuerTable.title, issuerTable.locale] }],
  });
  return { version: row!.version };
});

const automaticFields = new Set([
  'person.name', 'legal_entity.name', 'document.date', 'employment.registration_number', 'employment.kind', 'employment.start_date',
  'employment.end_date', 'employment.job_title', 'employment.unit', 'employment.establishment', 'employment.weekly_hours',
  ...letterFields.map(field => field.key),
]);

async function prepare(ctx: CommandContext, row: RequestRow, terms: ServiceTerms, options: { templateVersionId?: Id; automatic: boolean; preview: boolean }) {
  const [issuer] = await ctx.tx.select().from(issuerTable).where(issuerWhere(ctx, row.legalEntityId));
  const locale = issuer?.locale ?? dataLocale(ctx);
  const edition = options.templateVersionId
    ? Object.entries(terms.letterTemplates ?? {}).find(([, reference]) => reference.versionId === options.templateVersionId)
    : Object.entries(terms.letterTemplates ?? {}).find(([language]) => language === locale);
  if (!edition) throw refuse('domain_rule_violated', 'letter_template', ['templateVersionId']);
  const [language, reference] = edition;
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const date = Instant.inZone(ctx.clock.now(), entity.timeZone).date;
  const number = options.preview ? '—' : await nextNumber(ctx, series, { year: LocalDate.parts(date).year });
  const intake = row.intakeVersionId ? (await findVersion(ctx, row.intakeVersionId)).terms : terms;
  const values: Readonly<Record<string, string>> = {
    'request.protocol': row.protocol,
    'request.submitted_on': Instant.inZone(row.submittedAt, entity.timeZone).date,
    [numberField]: number,
    'issuer.name': entity.legalName,
    'issuer.tax_id': entity.taxIdFormatted,
    'signatory.name': issuer?.name ?? '',
    'signatory.title': issuer?.title ?? '',
  };
  const policy: TemplateRenderPolicy = {
    requireNonempty: true,
    values: ({ type, dataClass, fields }) => {
      if (type !== 'generated_letter' || (dataClass !== 'employment' && (options.automatic || dataClass !== row.dataClass))) {
        throw refuse('domain_rule_violated', 'letter_template', ['templateVersionId']);
      }
      if (!fields.includes(numberField)) throw refuse('domain_rule_violated', 'letter_number_required', ['templateVersionId']);
      if (dataClass !== row.dataClass && fields.some(field => field.startsWith(choicePrefix))) {
        throw refuse('domain_rule_violated', 'letter_fields_unsafe', ['templateVersionId']);
      }
      const unsafe = options.automatic ? fields.filter(field => !automaticFields.has(field) && !field.startsWith(choicePrefix)) : [];
      if (unsafe.length) throw refuse('domain_rule_violated', 'letter_fields_unsafe', ['templateVersionId'], { fields: unsafe.join(', ') });
      return Object.fromEntries(fields.flatMap((field) => {
        if (Object.hasOwn(values, field)) return [[field, values[field]!]];
        if (!field.startsWith(choicePrefix)) return [];
        const id = field.slice(choicePrefix.length);
        const item = intake.form.find(item => item.id === id && !item.otherParty && item.type !== 'text');
        const answer = row.answers[id];
        const chosen = typeof answer === 'string' ? [answer] : answer ?? [];
        const labels = chosen.map((id) => {
          const text = item?.options?.find(option => option.id === id)?.text;
          return text?.[language as LabelLocale] ?? '';
        });
        return labels.length && labels.every(Boolean) ? [[field, labels.join(', ')]] : [];
      }));
    },
  };
  return {
    number, policy,
    input: { templateId: reference.templateId, templateVersionId: reference.versionId, personId: row.dataSubjectPersonId,
      relationshipId: row.dataSubjectRelationshipId, legalEntityId: row.legalEntityId, language },
  };
}

async function issue(ctx: CommandContext, row: RequestRow, actor: Id | null, prepared: Awaited<ReturnType<typeof prepare>>) {
  const { input, number, policy } = prepared;
  const document = await generateDocumentFor(ctx, input, policy);
  const result: IssuedLetterView = { requestId: row.id, number, documentId: document.id, versionId: document.current!.id };
  const updated = await act(ctx, row, actor, {
    kind: 'resolve', code: 'done', body: `${key}.issued`, system: true,
    onMessage: async (messageId) => {
      const table = servicesIssuedLetter;
      const [letter] = await ctx.tx.insert(table).values({ organizationId: ctx.organization.id, requestId: row.id, number, documentId: result.documentId, documentVersionId: result.versionId, messageId }).returning();
      await recordAuditEvent(ctx, { action: 'services.document.issued', subject: auditSubject(row), changes: [{ table, id: letter!.id, fields: [table.number, table.documentId, table.messageId] }] });
      await publish(ctx, documentIssued, { subject: { kind: requestKind, id: row.id }, legalEntityId: row.legalEntityId, data: { requestId: row.id, documentId: result.documentId, versionId: result.versionId } });
    },
  });
  return { updated, result };
}

/** Agent preview is audited, but never creates a Document or claims a number. */
export const issueDocument = defineCommand('services.issueDocument', async (ctx, input: IssueDocumentInput): Promise<
  { readonly kind: 'preview'; readonly html: string } | ({ readonly kind: 'issued'; readonly version: number } & IssuedLetterView)
> => {
  const { row, actor } = await reached(ctx, input.requestId, 'desk');
  const { terms } = await findVersion(ctx, row.serviceVersionId);
  if (!terms.issue || terms.issue === 'none' || (row.subjectPersonId && !row.subjectSees)) throw refuse('domain_rule_violated', 'letter_issue_disabled');
  if (!may('resolve', row.state, row.holdReason)) throw refuse('domain_rule_violated', 'not_in_this_state');
  const prepared = await prepare(ctx, row, terms, { templateVersionId: input.templateVersionId, automatic: false, preview: input.preview === true });
  if (input.preview) {
    const html = await previewDocumentFor(ctx, prepared.input, prepared.policy);
    await recordAuditEvent(ctx, { action: 'services.document.previewed', subject: auditSubject(row), changes: [] });
    return { kind: 'preview', html };
  }
  const { updated, result } = await issue(ctx, row, actor, prepared);
  return { kind: 'issued', version: updated.version, ...result };
});

/** The independently fallible issuance must never undo intake or leave a partial letter. */
export async function tryAutomaticLetter(ctx: CommandContext, row: RequestRow, terms: ServiceTerms): Promise<RequestRow> {
  if (terms.issue !== 'automatic' || row.restricted || terms.approval !== 'none' || row.approvalCaseId || row.subjectPersonId !== null || row.state !== 'open') return row;
  try {
    return await commandSavepoint(ctx, async (isolated) => {
      const prepared = await prepare(isolated, row, terms, { automatic: true, preview: false });
      return (await issue(isolated, row, null, prepared)).updated;
    });
  }
  catch (error) {
    const reason = error instanceof HuvelaError ? error.params?.at ?? error.params?.fields : undefined;
    const body = `${key}.automatic_failed${typeof reason === 'string' && /^[a-z0-9_., ]+$/i.test(reason) ? `: ${reason}` : ''}`;
    const { message } = await postMessage(ctx, row, { kind: 'internal_note', authorKind: 'system', authorPersonId: null, body });
    await recordAuditEvent(ctx, { action: 'services.document.automatic_failed', subject: auditSubject(row), changes: [{ table: servicesMessage, id: message.id, fields: [servicesMessage.body] }] });
    return row;
  }
}

/** The demo uses the same pinned template, generation and closing Reply as the command. */
export async function issueDemoLetter(ctx: CommandContext, row: RequestRow, actor: Id, templateVersionId: Id) {
  const { terms } = await findVersion(ctx, row.serviceVersionId);
  return issue(ctx, row, actor, await prepare(ctx, row, terms, { templateVersionId, automatic: false, preview: false }));
}
