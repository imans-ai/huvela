/**
 * The Talent Profile: one per Person, kept by recruiting, with the professional content a candidate
 * gives or a recruiter types, skill tags from the Catalog `recruiting.tag` and the current CV.
 *
 * - `saveProfile` writes the professional content (send the version last read, 0 for none);
 *   `setTags` replaces the tags; `uploadCv` stores a CV (PDF or an image, its type read from the
 *   bytes by the `documents` kernel) as a Document attached to the profile, which becomes current.
 *   Each needs `huvela.recruiting.manage` over a Candidacy of the Person.
 * - `talentProfile` reads it for anyone who reaches a Candidacy of the Person, in their widest
 *   role: recruiters see everything; hiring managers and interviewers see the professional content,
 *   and the CV only once the identity is revealed, never tags or preferences.
 *
 * Hidden: who may write (a Candidacy in the actor's Grants), the CV's Document and its subject, the
 * tidy and checks of the content.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { catalogItems } from '../../../kernel/catalog';
import { type DocumentFile, documentFacts, storeDocumentFor } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { groupErrors } from '../configuration/errors';
import { PARTICIPATE, RECRUITING_MANAGE, RECRUITING_VIEW } from '../configuration/kinds';
import { managedPlaceOf, reachedCandidacies } from '../candidacies/access';
import { sightsOf, widestSight } from '../candidacies/sight';
import { recruitingCandidacy } from '../candidacies/schema';
import { PROFILE_LIMITS, type ProfileContent, type ProfilePreferences, profileProblem, tidyProfile } from './domain/profile';
import { CV_DOCUMENT_TYPE, POOL_ACTIVITY, TALENT_SEARCH, tagCatalog, talentProfileKind } from './kinds';
import { recruitingTalentProfile } from './schema';
import { poolProfileAccess } from './search';

const { refuse, notFound, noPermission } = groupErrors('talent');

export type ProfileRow = typeof recruitingTalentProfile.$inferSelect;

export interface ProfileInput extends Partial<ProfileContent> {
  readonly personId: Id;
}

/** The current CV, as the reader may open it through a read link. */
export interface CvView {
  readonly documentId: Id;
  readonly versionId: Id | null;
  readonly fileName: string | null;
}

export interface TalentProfileView {
  readonly personId: Id;
  /** `null`: no profile was written yet. */
  readonly id: Id | null;
  readonly headline: string | null;
  readonly summary: string | null;
  readonly experience: ProfileContent['experience'];
  readonly education: ProfileContent['education'];
  readonly languages: ProfileContent['languages'];
  readonly links: ProfileContent['links'];
  /** Recruiters only; `null` for anyone else. */
  readonly preferences: ProfilePreferences | null;
  /** Recruiters only; `null` for anyone else. */
  readonly tags: readonly string[] | null;
  /** `null` when there is none or the viewer may not see it (yet). */
  readonly cv: CvView | null;
  readonly canEdit: boolean;
  readonly version: number;
}

/** The profiles of some Persons. */
export async function profilesOf(ctx: OperationContext, personIds: readonly Id[]): Promise<ProfileRow[]> {
  if (personIds.length === 0) return [];
  return ctx.tx.select().from(recruitingTalentProfile)
    .where(and(eq(recruitingTalentProfile.organizationId, ctx.organization.id), inArray(recruitingTalentProfile.personId, [...new Set(personIds)])));
}

/** The professional content of a profile row, as a submission snapshots it. */
export const contentOf = (row: ProfileRow): ProfileContent => ({
  headline: row.headline,
  summary: row.summary,
  experience: row.experience,
  education: row.education,
  languages: row.languages,
  links: row.links,
  preferences: row.preferences,
});

/** The current CV of profiles, by profile id. */
export async function currentCvs(ctx: OperationContext, rows: readonly ProfileRow[]): Promise<ReadonlyMap<Id, CvView>> {
  const out = new Map<Id, CvView>();
  const withCv = rows.filter(row => row.cvDocumentId !== null);
  if (withCv.length === 0) return out;
  const documents = await documentFacts(ctx, { personIds: withCv.map(row => row.personId), types: [CV_DOCUMENT_TYPE] });
  for (const row of withCv) {
    const found = documents.find(item => item.id === row.cvDocumentId);
    out.set(row.id, { documentId: row.cvDocumentId!, versionId: found?.current?.id ?? null, fileName: found?.current?.fileName ?? null });
  }
  return out;
}

async function lockedProfile(ctx: CommandContext, personId: Id): Promise<ProfileRow | null> {
  const [row] = await ctx.tx.select().from(recruitingTalentProfile)
    .where(and(eq(recruitingTalentProfile.organizationId, ctx.organization.id), eq(recruitingTalentProfile.personId, personId))).for('update');
  return row ?? null;
}

/** The profile of a Person, created empty when there is none (inside a command that audits). */
export async function ensureProfile(ctx: CommandContext, personId: Id): Promise<ProfileRow> {
  const existing = await lockedProfile(ctx, personId);
  if (existing) return existing;
  const [row] = await ctx.tx.insert(recruitingTalentProfile).values({ organizationId: ctx.organization.id, personId }).returning();
  return row!;
}

const subjectOf = (row: ProfileRow) => ({ kind: talentProfileKind, id: row.id, personId: row.personId });

/** Writes a profile's content after its checks (the command and the demo come here). */
export async function writeProfile(ctx: CommandContext, input: ProfileInput, options: { expectVersion: boolean }): Promise<ProfileRow> {
  const existing = await lockedProfile(ctx, input.personId);
  if (options.expectVersion) ctx.expectVersion(existing?.version ?? 0);
  const content = tidyProfile({
    headline: input.headline ?? existing?.headline ?? null,
    summary: input.summary ?? existing?.summary ?? null,
    experience: input.experience ?? existing?.experience ?? [],
    education: input.education ?? existing?.education ?? [],
    languages: input.languages ?? existing?.languages ?? [],
    links: input.links ?? existing?.links ?? [],
    preferences: input.preferences ?? existing?.preferences ?? {},
  });
  const problem = profileProblem(content);
  if (problem) throw refuse('invalid_input', problem.rule, problem.path.map(String));
  const values = content;
  const [row] = existing
    ? await ctx.tx.update(recruitingTalentProfile).set({ ...values, version: existing.version + 1 })
        .where(and(eq(recruitingTalentProfile.organizationId, ctx.organization.id), eq(recruitingTalentProfile.id, existing.id))).returning()
    : await ctx.tx.insert(recruitingTalentProfile).values({ organizationId: ctx.organization.id, personId: input.personId, ...values }).returning();
  await recordAuditEvent(ctx, {
    action: existing ? 'recruiting.talent_profile.changed' : 'recruiting.talent_profile.created',
    subject: subjectOf(row!),
    changes: [{ table: recruitingTalentProfile, id: row!.id, fields: [recruitingTalentProfile.headline, recruitingTalentProfile.summary, recruitingTalentProfile.experience, recruitingTalentProfile.education, recruitingTalentProfile.languages, recruitingTalentProfile.links, recruitingTalentProfile.preferences] }],
  });
  return row!;
}

/** Writes the professional content of a candidate's Talent Profile. */
export const saveProfile = defineCommand('recruiting.saveProfile', async (ctx, input: ProfileInput): Promise<TalentProfileView> => {
  await managedPlaceOf(ctx, input.personId);
  await writeProfile(ctx, input, { expectVersion: true });
  return readProfile(ctx, input.personId);
});

/** Replaces the skill tags of a candidate's Talent Profile with codes of the Catalog `recruiting.tag`. */
export const setTags = defineCommand('recruiting.setTags', async (ctx, input: { personId: Id; tags: readonly string[] }): Promise<TalentProfileView> => {
  const place = await managedPlaceOf(ctx, input.personId);
  const tags = [...new Set(input.tags.map(tag => tag.trim()).filter(tag => tag !== ''))];
  if (tags.length > PROFILE_LIMITS.tags) throw refuse('invalid_input', 'too_many_tags', ['tags']);
  const known = new Set((await catalogItems(ctx, { kind: tagCatalog.key, legalEntityId: place.legalEntityId })).items.map(item => item.code));
  const unknown = tags.findIndex(tag => !known.has(tag));
  if (unknown >= 0) throw refuse('invalid_input', 'unknown_tag', ['tags', String(unknown)]);
  const row = await ensureProfile(ctx, input.personId);
  ctx.expectVersion(row.version);
  const [updated] = await ctx.tx.update(recruitingTalentProfile).set({ tags, version: row.version + 1 })
    .where(and(eq(recruitingTalentProfile.organizationId, ctx.organization.id), eq(recruitingTalentProfile.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'recruiting.talent_profile.tagged',
    subject: subjectOf(updated!),
    changes: [{ table: recruitingTalentProfile, id: row.id, fields: [{ column: recruitingTalentProfile.tags, from: row.tags.join(','), to: tags.join(',') }] }],
  });
  return readProfile(ctx, input.personId);
});

/** Stores a CV as a Document of the profile and makes it current (inside a command that may have authorised it already). */
export async function writeCv(ctx: CommandContext, input: { personId: Id; legalEntityId: Id; file: DocumentFile; documentId?: Id }): Promise<ProfileRow> {
  const row = await ensureProfile(ctx, input.personId);
  const stored = await storeDocumentFor(ctx, {
    type: CV_DOCUMENT_TYPE,
    personId: input.personId,
    legalEntityId: input.legalEntityId,
    subject: { kind: talentProfileKind, id: row.id },
    dataClass: 'recruitment',
    retentionRule: POOL_ACTIVITY,
    title: null,
    file: input.file,
    ...(input.documentId ? { id: input.documentId } : {}),
  });
  const [updated] = await ctx.tx.update(recruitingTalentProfile).set({ cvDocumentId: stored.id, version: row.version + 1 })
    .where(and(eq(recruitingTalentProfile.organizationId, ctx.organization.id), eq(recruitingTalentProfile.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'recruiting.talent_profile.cv_stored',
    subject: subjectOf(updated!),
    changes: [{ table: recruitingTalentProfile, id: row.id, fields: [recruitingTalentProfile.cvDocumentId] }],
  });
  return updated!;
}

/** Uploads a candidate's CV (PDF or an image, at most the documents kernel's size), which becomes the current one. */
export const uploadCv = defineCommand('recruiting.uploadCv', async (ctx, input: { personId: Id; file: { name: string; content: string } }): Promise<TalentProfileView> => {
  const place = await managedPlaceOf(ctx, input.personId);
  const existing = await lockedProfile(ctx, input.personId);
  ctx.expectVersion(existing?.version ?? 0);
  await writeCv(ctx, { personId: input.personId, legalEntityId: place.legalEntityId, file: input.file });
  return readProfile(ctx, input.personId);
});

async function readProfile(ctx: OperationContext, personId: Id): Promise<TalentProfileView> {
  const reached = await reachedCandidacies(ctx, eq(recruitingCandidacy.personId, personId));
  const sight = widestSight([...(await sightsOf(ctx, reached)).values()]);
  if (sight === null || !sight.profile) throw notFound('talent_profile');
  const [row] = await profilesOf(ctx, [personId]);
  return profileView(row, personId, {
    cv: row && sight.cv ? (await currentCvs(ctx, [row])).get(row.id) ?? null : null,
    tags: sight.tags,
    canEdit: reached.some(item => item.granted) && ctx.can(RECRUITING_MANAGE),
  });
}

function profileView(row: ProfileRow | undefined, personId: Id, sight: { cv: CvView | null; tags: boolean; canEdit: boolean }): TalentProfileView {
  return {
    personId,
    id: row?.id ?? null,
    headline: row?.headline ?? null,
    summary: row?.summary ?? null,
    experience: row?.experience ?? [],
    education: row?.education ?? [],
    languages: row?.languages ?? [],
    links: row?.links ?? [],
    preferences: sight.tags ? row?.preferences ?? {} : null,
    tags: sight.tags ? row?.tags ?? [] : null,
    cv: sight.cv,
    canEdit: sight.canEdit,
    version: row?.version ?? 0,
  };
}

/** The Talent Profile of a Person, for anyone who reaches one of their Candidacies, in their widest role. */
export const talentProfile = defineQuery('recruiting.talentProfile', async (ctx, input: { personId: Id }): Promise<TalentProfileView> => {
  if (!ctx.can(RECRUITING_VIEW) && !ctx.can(PARTICIPATE)) throw noPermission(PARTICIPATE);
  return readProfile(ctx, input.personId);
});

/** The same professional profile, projected through an active membership instead of a Candidacy. */
export const poolTalentProfile = defineQuery('recruiting.poolTalentProfile', async (ctx, input: { personId: Id }): Promise<TalentProfileView> => {
  if (!ctx.can(TALENT_SEARCH)) throw noPermission(TALENT_SEARCH);
  if (!await poolProfileAccess(ctx, input.personId)) throw notFound('talent_profile');
  return profileView((await profilesOf(ctx, [input.personId]))[0], input.personId, { cv: null, tags: true, canEdit: false });
});
