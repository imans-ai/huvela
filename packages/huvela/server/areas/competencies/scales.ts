/**
 * Proficiency Scales: immutable versions grouped by family. Publishing a family's first version or
 * a new one is the only write; the publisher says whether the new version is comparable with the
 * previous one, which decides where trends may be drawn.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../kernel/http';
import { type Id, newId } from '../../kernel/ids';
import type { Instant } from '../../kernel/time';
import { type ScaleVersionLink, areComparable, comparableVersions, scaleIssue } from './domain/scale';
import { actorLabel, cleanText, familyCode, notFound, proficiencyScaleKind, refuse } from './kinds';
import { type LocalizedText, type StoredScaleLevel, competenciesScaleVersion } from './schema';

export interface ScaleVersionView {
  readonly id: Id;
  readonly family: string;
  readonly number: number;
  readonly name: LocalizedText;
  readonly levels: readonly StoredScaleLevel[];
  readonly comparableWithPrevious: boolean;
  /** Every version of the family this one may be compared with, itself included. */
  readonly comparableWith: readonly Id[];
  /** Whether it is the family's latest version (what a new competency version is rated on by default). */
  readonly latest: boolean;
  readonly publishedAt: Instant;
}

export interface ScaleFamilyView {
  readonly family: string;
  /** The latest version first. */
  readonly versions: readonly ScaleVersionView[];
}

export interface PublishScaleInput {
  readonly family: string;
  readonly name: LocalizedText;
  readonly levels: readonly { readonly name: LocalizedText; readonly anchor: LocalizedText }[];
  readonly comparableWithPrevious?: boolean;
  /** For the demo and import: the id of the new version. */
  readonly newId?: Id;
}

type ScaleRow = typeof competenciesScaleVersion.$inferSelect;

async function allVersions(ctx: OperationContext): Promise<ScaleRow[]> {
  return ctx.tx.select().from(competenciesScaleVersion)
    .where(eq(competenciesScaleVersion.organizationId, ctx.organization.id))
    .orderBy(asc(competenciesScaleVersion.family), asc(competenciesScaleVersion.number));
}

const linkOf = (row: ScaleRow): ScaleVersionLink => ({ id: row.id, family: row.family, number: row.number, comparableWithPrevious: row.comparableWithPrevious });

function viewOf(row: ScaleRow, all: readonly ScaleRow[]): ScaleVersionView {
  const links = all.map(linkOf);
  const latest = Math.max(...all.filter(other => other.family === row.family).map(other => other.number));
  return {
    id: row.id,
    family: row.family,
    number: row.number,
    name: row.name,
    levels: row.levels,
    comparableWithPrevious: row.comparableWithPrevious,
    comparableWith: comparableVersions(links, row.id),
    latest: row.number === latest,
    publishedAt: row.publishedAt,
  };
}

/** Publishes the next version of a scale family (the first when the family is new). */
export const publishScale = defineCommand('competencies.publishScale', async (ctx, input: PublishScaleInput): Promise<ScaleVersionView> => {
  const family = familyCode(input.family);
  const name = cleanText(input.name, ['name'], true);
  const levels: StoredScaleLevel[] = input.levels.map((level, index) => ({
    level: index + 1,
    name: cleanText(level.name, ['levels', index, 'name'], false),
    anchor: cleanText(level.anchor, ['levels', index, 'anchor'], false),
  }));
  const issue = scaleIssue(levels);
  if (issue) throw refuse('invalid_input', `scale_${issue.issue}`, issue.index === null ? ['levels'] : ['levels', issue.index]);
  const previous = (await allVersions(ctx)).filter(row => row.family === family);
  const number = previous.length === 0 ? 1 : Math.max(...previous.map(row => row.number)) + 1;
  const comparableWithPrevious = number > 1 && (input.comparableWithPrevious ?? false);
  const id = input.newId ?? newId();
  await ctx.tx.insert(competenciesScaleVersion).values({
    id,
    organizationId: ctx.organization.id,
    family,
    number,
    name,
    levels,
    comparableWithPrevious,
    publishedAt: ctx.clock.now(),
    publishedBy: actorLabel(ctx),
  });
  await recordAuditEvent(ctx, { action: 'competencies.scale.published', subject: { kind: proficiencyScaleKind, id } });
  return scaleVersion(ctx, { id });
});

/** Every scale family with its versions, the latest first. */
export const scales = defineQuery('competencies.scales', async (ctx, _input: Record<string, never> = {}): Promise<ScaleFamilyView[]> => {
  const all = await allVersions(ctx);
  const families = [...new Set(all.map(row => row.family))];
  return families.map(family => ({
    family,
    versions: all.filter(row => row.family === family).sort((a, b) => b.number - a.number).map(row => viewOf(row, all)),
  }));
});

/** One scale version. */
export const scaleVersion = defineQuery('competencies.scaleVersion', async (ctx, input: { id: Id }): Promise<ScaleVersionView> => {
  const all = await allVersions(ctx);
  const row = all.find(candidate => candidate.id === input.id);
  if (!row) throw notFound('proficiency_scale');
  return viewOf(row, all);
});

/** The scale versions with these ids, for the reads that show levels. Unknown ids are left out. */
export async function scaleVersionsById(ctx: OperationContext, ids: readonly Id[]): Promise<Map<Id, ScaleRow>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select().from(competenciesScaleVersion)
    .where(and(eq(competenciesScaleVersion.organizationId, ctx.organization.id), inArray(competenciesScaleVersion.id, [...new Set(ids)])));
  return new Map(rows.map(row => [row.id, row]));
}

/** A comparison of scale versions over the Organization's whole set, read once. */
export async function scaleComparator(ctx: OperationContext): Promise<(a: Id, b: Id) => boolean> {
  const links = (await allVersions(ctx)).map(linkOf);
  return (a, b) => areComparable(links, a, b);
}

/** Whether two scale versions are comparable: the same version, or one run of a family declared comparable. */
export const comparableScales = defineQuery('competencies.comparableScales', async (ctx, input: { a: Id; b: Id }): Promise<boolean> =>
  (await scaleComparator(ctx))(input.a, input.b));
