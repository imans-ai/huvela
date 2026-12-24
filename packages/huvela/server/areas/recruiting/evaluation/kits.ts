/**
 * Interview Kits (ADR 0074): a questionnaire with guidance for the interviewer. Saving a kit
 * publishes the next questionnaire version of its key and opens the identified Collection its
 * scorecards are answered in (class `recruitment`; answers recorded on behalf under
 * `huvela.recruiting.manage`); a save that changes no question, guidance or name keeps the version.
 * A question left out is retired: hidden in the new version, never removed, so earlier scorecards
 * keep their meaning. Rated questions are 1 to 4 with written anchors and "not observed"; every kit
 * asks for the overall recommendation; nothing totals the ratings.
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { openCollection, publishQuestionnaire } from '../../../kernel/questionnaire';
import { actorId, groupErrors, text } from '../configuration/errors';
import { PARTICIPATE, RECRUITING_CONFIGURE, RECRUITING_MANAGE, RECRUITING_VIEW } from '../configuration/kinds';
import { MESSAGE_LOCALES, type MessageLocale } from '../messages/domain/render';
import { type ChecklistConfirmation, type PublicationEvidence, confirmPublication } from '../openings/publication';
import { type KitQuestion, type KitQuestionInput, MAX_TEXT, kitDefinition, kitQuestions } from './domain/model';
import { KIT_KEY_PREFIX, interviewKitKind } from './kinds';
import { recruitingInterviewKit, recruitingInterviewKitVersion } from './schema';

const { refuse, notFound, noPermission } = groupErrors('evaluation');

export type KitRow = typeof recruitingInterviewKit.$inferSelect;
export type KitVersionRow = typeof recruitingInterviewKitVersion.$inferSelect;

export interface InterviewKitInput {
  /** Absent: a new kit. */
  readonly id?: Id | null;
  readonly name: string;
  /** The language its texts are written in (default `pt-br`). */
  readonly locale?: MessageLocale | null;
  readonly guidance?: string | null;
  readonly active?: boolean;
  readonly questions: readonly KitQuestionInput[];
  readonly checklist?: ChecklistConfirmation;
}

export interface InterviewKitView {
  readonly id: Id;
  readonly name: string;
  readonly locale: MessageLocale;
  readonly guidance: string | null;
  readonly active: boolean;
  /** The questions of the current version, retired ones left out. */
  readonly questions: readonly KitQuestion[];
  readonly latest: number;
  readonly version: number;
  readonly versionId: Id;
  readonly publication: Pick<PublicationEvidence, 'pack' | 'checklistVersion' | 'status'> | null;
}

const viewOf = (row: KitRow, version: KitVersionRow): InterviewKitView => ({
  id: row.id,
  name: row.name,
  locale: row.locale,
  guidance: row.guidance,
  active: row.active,
  questions: row.questions.filter(question => !question.retired),
  latest: row.latest,
  version: row.version,
  versionId: version.id,
  publication: version.publication ? { pack: version.publication.pack, checklistVersion: version.publication.checklistVersion, status: version.publication.status } : null,
});

/** The current version of each kit. */
export async function currentKitVersions(ctx: OperationContext, kits: readonly KitRow[]): Promise<ReadonlyMap<Id, KitVersionRow>> {
  if (kits.length === 0) return new Map();
  const rows = await ctx.tx.select().from(recruitingInterviewKitVersion).where(and(
    eq(recruitingInterviewKitVersion.organizationId, ctx.organization.id),
    inArray(recruitingInterviewKitVersion.kitId, kits.map(kit => kit.id)),
  ));
  return new Map(kits.flatMap((kit) => {
    const found = rows.find(row => row.kitId === kit.id && row.number === kit.latest);
    return found ? [[kit.id, found] as const] : [];
  }));
}

/** Kit versions by id. */
export async function kitVersionsById(ctx: OperationContext, ids: readonly Id[]): Promise<ReadonlyMap<Id, KitVersionRow>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select().from(recruitingInterviewKitVersion)
    .where(and(eq(recruitingInterviewKitVersion.organizationId, ctx.organization.id), inArray(recruitingInterviewKitVersion.id, [...new Set(ids)])));
  return new Map(rows.map(row => [row.id, row]));
}

export async function findKit(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<KitRow> {
  const query = ctx.tx.select().from(recruitingInterviewKit).where(and(eq(recruitingInterviewKit.organizationId, ctx.organization.id), eq(recruitingInterviewKit.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('interview_kit');
  return row;
}

/** Publishes the kit's questions as a questionnaire version and, when it is a new one, opens its Collection. */
async function publishVersion(ctx: CommandContext, kit: KitRow, number: number, confirmation: ChecklistConfirmation | undefined): Promise<KitVersionRow> {
  const definition = kitDefinition({ key: kit.questionnaireKey, name: kit.name, guidance: kit.guidance, locale: kit.locale, questions: kit.questions });
  const published = await publishQuestionnaire(ctx, { definition });
  const [previous] = await ctx.tx.select().from(recruitingInterviewKitVersion)
    .where(and(eq(recruitingInterviewKitVersion.organizationId, ctx.organization.id), eq(recruitingInterviewKitVersion.kitId, kit.id)))
    .orderBy(desc(recruitingInterviewKitVersion.number)).limit(1);
  if (previous?.publication && previous.questionnaireVersionId === published.versionId && !confirmation) return previous;
  const publication = await confirmPublication(ctx, confirmation);
  if (previous?.publication && previous.questionnaireVersionId === published.versionId
    && previous.publication.pack === publication.pack && previous.publication.checklistVersion === publication.checklistVersion) return previous;
  const collection = await openCollection(ctx, { versionId: published.versionId, identityMode: 'identified', dataClass: 'recruitment', onBehalfCapability: RECRUITING_MANAGE });
  const [row] = await ctx.tx.insert(recruitingInterviewKitVersion).values({
    organizationId: ctx.organization.id,
    kitId: kit.id,
    number,
    name: kit.name,
    locale: kit.locale,
    guidance: kit.guidance,
    questions: kit.questions,
    questionnaireVersionId: published.versionId,
    collectionId: collection.id,
    publication,
    createdBy: actorId(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'recruiting.publication_checklist.confirmed',
    subject: { kind: interviewKitKind, id: kit.id },
    changes: [{ table: recruitingInterviewKitVersion, id: row!.id, fields: [{ column: recruitingInterviewKitVersion.publication, to: JSON.stringify(publication) }] }],
  });
  return row!;
}

/** Writes a kit and, when its content changed, its next version, with the audit event; the command and the demo come here. */
export async function writeInterviewKit(ctx: CommandContext, input: InterviewKitInput & { readonly newId?: Id }): Promise<InterviewKitView> {
  const name = text(input.name) ?? '';
  if (name.length > 120) throw refuse('invalid_input', 'kit_name_too_long', ['name']);
  const locale = input.locale ?? 'pt-br';
  if (!(MESSAGE_LOCALES as readonly string[]).includes(locale)) throw refuse('invalid_input', 'locale_invalid', ['locale']);
  const guidance = text(input.guidance);
  if (guidance !== null && guidance.length > MAX_TEXT) throw refuse('invalid_input', 'text_too_long', ['guidance']);
  const existing = input.id ? await findKit(ctx, input.id, { lock: true }) : null;
  if (existing) ctx.expectVersion(existing.version);
  const checked = kitQuestions(name, existing?.questions ?? [], input.questions);
  if ('rule' in checked) throw refuse('invalid_input', checked.rule, 'index' in checked ? ['questions', String(checked.index), 'text'] : [checked.rule === 'kit_name_required' ? 'name' : 'questions']);
  const of = ctx.organization.id;
  let row: KitRow;
  if (existing) {
    [row] = await ctx.tx.update(recruitingInterviewKit)
      .set({ name, locale, guidance, questions: checked.questions, active: input.active ?? existing.active, version: existing.version + 1 })
      .where(and(eq(recruitingInterviewKit.organizationId, of), eq(recruitingInterviewKit.id, existing.id))).returning() as [KitRow];
  }
  else {
    const id = input.newId ?? newId();
    [row] = await ctx.tx.insert(recruitingInterviewKit).values({
      organizationId: of,
      id,
      name,
      locale,
      guidance,
      questions: checked.questions,
      // The key names the kit itself, so two kits never share a questionnaire.
      questionnaireKey: `${KIT_KEY_PREFIX}${id.replace(/-/g, '_')}`,
      active: input.active ?? true,
      latest: 1,
      createdBy: actorId(ctx),
    }).returning() as [KitRow];
  }
  const version = await publishVersion(ctx, row, existing ? existing.latest + 1 : 1, input.checklist);
  if (version.number !== row.latest) {
    [row] = await ctx.tx.update(recruitingInterviewKit).set({ latest: version.number })
      .where(and(eq(recruitingInterviewKit.organizationId, of), eq(recruitingInterviewKit.id, row.id))).returning() as [KitRow];
  }
  await recordAuditEvent(ctx, {
    action: existing ? 'recruiting.interview_kit.changed' : 'recruiting.interview_kit.created',
    subject: { kind: interviewKitKind, id: row.id },
    changes: [{
      table: recruitingInterviewKit,
      id: row.id,
      fields: [{ column: recruitingInterviewKit.name, to: name }, { column: recruitingInterviewKit.latest, to: row.latest }, { column: recruitingInterviewKit.active, to: row.active }, recruitingInterviewKit.questions],
    }],
  });
  return viewOf(row, version);
}

/** Creates or changes an Interview Kit (`huvela.recruiting.configure`); an edit sends the version last read. */
export const saveInterviewKit = defineCommand('recruiting.saveInterviewKit', async (ctx, input: InterviewKitInput): Promise<InterviewKitView> => {
  if (!ctx.can(RECRUITING_CONFIGURE)) throw noPermission(RECRUITING_CONFIGURE);
  return writeInterviewKit(ctx, input);
});

/** The Interview Kits, active first, by name: for the settings and for asking for scorecards. */
export const interviewKits = defineQuery('recruiting.interviewKits', async (ctx, input: { activeOnly?: boolean }): Promise<InterviewKitView[]> => {
  if (!ctx.can(RECRUITING_CONFIGURE) && !ctx.can(RECRUITING_VIEW) && !ctx.can(PARTICIPATE)) throw noPermission(RECRUITING_VIEW);
  const rows = await ctx.tx.select().from(recruitingInterviewKit)
    .where(and(eq(recruitingInterviewKit.organizationId, ctx.organization.id), input.activeOnly ? eq(recruitingInterviewKit.active, true) : undefined))
    .orderBy(asc(recruitingInterviewKit.name));
  const versions = await currentKitVersions(ctx, rows);
  return rows.flatMap((row) => {
    const version = versions.get(row.id);
    return version ? [viewOf(row, version)] : [];
  }).sort((a, b) => Number(b.active) - Number(a.active));
});
