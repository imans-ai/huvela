/**
 * Publishing Questionnaire versions (ADR 0009): a definition becomes the next immutable version of
 * its key, with its item index, provided it keeps every item and option of the previous version.
 * Publishing the same definition again is a no-op, so areas can publish from code at every boot.
 */
import { and, asc, desc, eq } from 'drizzle-orm';
import { exemptFromAudit, recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type OperationContext, defineCommand } from '../http';
import type { Id } from '../ids';
import { type QuestionnaireDefinition, evolutionProblems, itemIndex, parseDefinition, sameDefinition } from './domain/definition';
import { versionKind } from './kinds';
import { questionnaire, questionnaireItem, questionnaireVersion } from './schema';

/** A published version, as the publishing area keeps it. */
export interface PublishedVersion {
  readonly questionnaireId: Id;
  readonly versionId: Id;
  readonly key: string;
  readonly number: number;
}

/** A version with its document and the ids of its items, for the engine's own use. */
export interface LoadedVersion {
  readonly id: Id;
  readonly definition: QuestionnaireDefinition;
  readonly itemIds: ReadonlyMap<string, Id>;
}

/**
 * Publishes `definition` (validated) as the next version of its key and returns it. `invalid_input`
 * names what is wrong with the document; `domain_rule_violated` lists what it breaks of the
 * previous version (`details.problems`: an item or option removed, an item retyped).
 */
export const publishQuestionnaire = defineCommand('questionnaire.publish', async (ctx, input: { definition: unknown }): Promise<PublishedVersion> => {
  const definition = parseDefinition(input.definition);
  const organizationId = ctx.organization.id;
  await ctx.tx.insert(questionnaire).values({ organizationId, key: definition.key }).onConflictDoNothing();
  const [owner] = await ctx.tx.select().from(questionnaire)
    .where(and(eq(questionnaire.organizationId, organizationId), eq(questionnaire.key, definition.key)))
    .for('update');
  const [latest] = await ctx.tx.select().from(questionnaireVersion)
    .where(and(eq(questionnaireVersion.organizationId, organizationId), eq(questionnaireVersion.questionnaireId, owner!.id)))
    .orderBy(desc(questionnaireVersion.number))
    .limit(1);
  const published = (id: Id, number: number): PublishedVersion => ({ questionnaireId: owner!.id, versionId: id, key: definition.key, number });

  if (latest && sameDefinition(latest.definition, definition)) {
    // Nothing changed. When an area's own command publishes, that command records its event.
    if (ctx.operation === 'questionnaire.publish') exemptFromAudit(ctx, { reason: 'questionnaire version already published' });
    return published(latest.id, latest.number);
  }
  if (latest) {
    const problems = evolutionProblems(latest.definition, definition);
    if (problems.length > 0) {
      throw new HuvelaError('domain_rule_violated', {
        i18nKey: 'huvela.questionnaire.errors.version_breaks_previous',
        message: 'A new version hides items and options instead of removing or retyping them',
        details: { problems },
      });
    }
  }
  const number = (latest?.number ?? 0) + 1;
  const [version] = await ctx.tx.insert(questionnaireVersion)
    .values({ organizationId, questionnaireId: owner!.id, number, definition })
    .returning({ id: questionnaireVersion.id });
  await ctx.tx.insert(questionnaireItem)
    .values(itemIndex(definition).map(item => ({ organizationId, versionId: version!.id, ...item })));
  await recordAuditEvent(ctx, { action: 'questionnaire.version.published', subject: { kind: versionKind, id: version!.id } });
  return published(version!.id, number);
});

/** A version of this Organization with its item ids, or `not_found`. */
export async function loadVersion(ctx: OperationContext, versionId: Id): Promise<LoadedVersion> {
  const [version] = await ctx.tx.select({ id: questionnaireVersion.id, definition: questionnaireVersion.definition })
    .from(questionnaireVersion)
    .where(and(eq(questionnaireVersion.organizationId, ctx.organization.id), eq(questionnaireVersion.id, versionId)));
  if (!version) throw new HuvelaError('not_found', { params: { subject: 'questionnaire_version' } });
  const items = await ctx.tx.select({ id: questionnaireItem.id, key: questionnaireItem.key })
    .from(questionnaireItem)
    .where(and(eq(questionnaireItem.organizationId, ctx.organization.id), eq(questionnaireItem.versionId, versionId)))
    .orderBy(asc(questionnaireItem.position));
  return { id: version.id, definition: version.definition, itemIds: new Map(items.map(item => [item.key, item.id])) };
}
