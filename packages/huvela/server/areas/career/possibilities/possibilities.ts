import { and, desc, eq, gt, isNull, lte, or, sql } from 'drizzle-orm';
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { compare } from '../../competencies';
import { certificationStatus } from '../../learning';
import { type JobView, jobArchitecture, jobArchitectures, listJobs } from '../../org';
import { linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { careerDenied, careerLens, careerManage, careerMissing, careerRefused, careerSelf, careerToday, careerView, inOrganization } from '../profile/access';
import { composePaths, linkKinds } from './domain/paths';
import { payDisclosure, performanceResults } from './ports';
import { careerLink as l } from './schema';

export const careerLinkKind = defineSubjectKind('career_link');
const note = z.string().trim().max(2000).nullable().optional();
export const saveCareerLinkInput = z.object({ id: Id.schema.optional(), fromJobId: Id.schema, toJobId: Id.schema, kind: z.enum(linkKinds),
  validFrom: LocalDate.schema, validTo: LocalDate.schema.nullable().optional(), note, typicalExperience: note });
export const possibilitiesInput = z.object({ relationshipId: Id.schema, date: LocalDate.schema.optional(), targetJobId: Id.schema.optional() });
export const jobCatalogueInput = z.object({ on: LocalDate.schema.optional() });
const shape = pgTable('career_subject', { id: uuid('id').$type<Id>().notNull(), personId: uuid('person_id'), entity: uuid('entity'), unit: uuid('unit') });

const jobCard = (job: JobView) => ({ id: job.id, title: job.title, description: job.summary ?? job.description, familyId: job.familyId, levelId: job.levelId, requirements: job.requirements });

export const saveCareerLink = defineCommand('career.saveCareerLink', async (ctx, raw: z.input<typeof saveCareerLinkInput>) => {
  if (!ctx.can(careerManage)) throw careerDenied();
  const { id, ...input } = saveCareerLinkInput.parse(raw);
  if (input.fromJobId === input.toJobId || (input.validTo && input.validTo <= input.validFrom)) throw careerRefused('invalid_career_link');
  const jobs = await listJobs(ctx, { on: input.validFrom });
  if (![input.fromJobId, input.toJobId].every(id => jobs.some(job => job.id === id))) throw careerMissing('org_job');
  const base = and(inOrganization(ctx, l), eq(l.fromJobId, input.fromJobId), eq(l.toJobId, input.toJobId));
  const byId = and(inOrganization(ctx, l), id ? eq(l.id, id) : base, id ? undefined : eq(l.validFrom, input.validFrom));
  const [previous] = await ctx.tx.select().from(l).where(byId).for('update');
  if (id && !previous) throw careerMissing('career_link');
  ctx.expectVersion(previous?.version ?? 0);
  const values = { ...input, validTo: input.validTo ?? null, typicalExperience: input.typicalExperience ?? null, note: input.note ?? null, version: (previous?.version ?? 0) + 1 };
  const [row] = previous
    ? await ctx.tx.update(l).set(values).where(byId).returning()
    : await ctx.tx.insert(l).values({ organizationId: ctx.organization.id, ...values }).onConflictDoNothing().returning();
  if (!row) throw careerRefused('career_link_changed');
  await recordAuditEvent(ctx, { action: 'career.link.saved', subject: { kind: careerLinkKind, id: row.id }, changes: [{ table: l, id: row.id, fields: [l.kind, l.validFrom, l.validTo, l.note, l.typicalExperience] }] });
  return row;
});

export const jobCatalogue = defineQuery('career.jobCatalogue', async (ctx, raw: z.input<typeof jobCatalogueInput>) => {
  if (!ctx.can(careerView) && (!ctx.can(careerSelf) || !await linkedPersonOf(ctx))) throw careerDenied();
  const { on = careerToday(ctx) } = jobCatalogueInput.parse(raw);
  return (await listJobs(ctx, { on, internallyVisible: true })).map(jobCard);
});

function unavailable(error: unknown): boolean {
  return error instanceof HuvelaError && ['no_permission', 'no_access', 'not_found', 'unsupported'].includes(error.code);
}

export const possibilities = defineQuery('career.possibilities', async (ctx, raw: z.input<typeof possibilitiesInput>) => {
  const { relationshipId, date = careerToday(ctx), targetJobId } = possibilitiesInput.parse(raw);
  const [fact] = await relationshipFacts(ctx, { relationshipIds: [relationshipId], on: date });
  if (!fact) throw careerMissing('employment_relationship');
  const lens = await careerLens(ctx, fact.personId, fact.relationshipId);
  const subjects = [{ id: fact.relationshipId, person_id: fact.personId, entity: fact.legalEntityId, unit: Id.schema.safeParse(fact.unitId).data ?? null }];
  const [accessible] = await readWithAccess(ctx, { capability: lens.capability, subjectKind: 'employment_relationship', tables: l, logAllClasses: true,
    selfOnly: lens.audience === 'self', fields: { visible: ['development'] }, subject: { person: shape.personId, relationship: shape.id, legalEntity: shape.entity, unit: shape.unit },
    query: ({ where, select }) => ctx.tx.select({ ...select, id: sql<Id>`${shape.id}`, accessPersonId: sql`${shape.personId}`, visible: sql<boolean>`true` })
      .from(sql`jsonb_to_recordset(${JSON.stringify(subjects)}::jsonb) as "career_subject"("id" uuid, "person_id" uuid, "entity" uuid, "unit" uuid)`).where(where),
  });
  if (!accessible?.visible) throw careerDenied();
  if (fact.kind === 'contractor' || fact.kind === 'external_worker') return { currentJob: null, paths: [] };
  const current = Id.schema.safeParse(fact.jobId).data;
  const jobs = await listJobs(ctx, { on: date, legalEntityId: fact.legalEntityId, internallyVisible: true });
  const catalogue = new Map(jobs.map(job => [job.id, job]));
  const architecture = current ? await jobArchitecture(ctx, { id: current, on: date }) : null;
  const level = architecture?.level;
  const family = architecture?.family;
  const candidates = level && family ? jobs.filter(job => job.familyId === family.id).map(job => job.id) : [];
  const levels = candidates.length > 0 ? await jobArchitectures(ctx, { jobIds: candidates, date }) : new Map();
  const lateral = candidates.filter(id => levels.get(id)?.level?.rankInTrack === level?.rankInTrack && levels.get(id)?.level?.track === level?.track);
  const links = current
    ? await ctx.tx.select().from(l).where(and(inOrganization(ctx, l), eq(l.fromJobId, current), lte(l.validFrom, date),
        or(isNull(l.validTo), gt(l.validTo, date)))).orderBy(desc(l.validFrom), desc(l.id))
    : [];
  const seen = new Set<Id>();
  const activeLinks = links.filter((row) => {
    if (seen.has(row.toJobId)) return false;
    seen.add(row.toJobId);
    return true;
  });
  const paths = targetJobId
    ? [{ id: targetJobId, reason: 'catalogue' as const, note: null }]
    : current
      ? composePaths({ current, visible: [...catalogue.keys()], lateral,
          typical: architecture?.typicalNext.filter(job => job.internallyVisible).map(job => ({ id: job.jobId, reason: job.kind })) ?? [],
          links: activeLinks.map(row => ({ id: row.toJobId, kind: row.kind, note: row.note })),
        })
      : [];
  const result = await Promise.all(paths.flatMap((path) => {
    const job = catalogue.get(path.id);
    if (!job) return [];
    return [(async () => {
      const input = { relationshipId, date, jobId: job.id };
      const comparison = await compare(ctx, { relationshipId, targetJobId: job.id, date }).catch((error: unknown) => {
        if (!unavailable(error)) throw error;
        return null;
      });
      const required = job.requirements?.certifications ?? [];
      const certifications = required.length
        ? await certificationStatus(ctx, { relationshipId, date, certificationCodes: required.map(item => item.name) })
            .catch((error: unknown) => {
              if (!unavailable(error)) throw error;
              return [];
            })
        : [];
      return { ...path, job: jobCard(job), competencies: (comparison?.entries ?? []).map(entry => ({ id: entry.competencyId, name: entry.name,
        state: entry.state, expected: entry.expectedLevelName, assessed: entry.assessed?.levelName ?? null })),
      certifications: required.map((item) => {
        const found = certifications.find(row => row.certificationCode === item.name);
        return { title: found?.title ?? item.name, strength: item.strength,
          state: found?.status === 'met' || found?.status === 'expiring'
            ? 'held'
            : found?.status === 'expired'
              ? 'expired'
              : found?.status === 'due' || found?.status === 'overdue' || found?.status === 'prerequisite_missing' ? 'missing' : 'unspecified' };
      }), payRange: await payDisclosure(ctx, input), performance: await performanceResults(ctx, input) };
    })()];
  }));
  const currentJob = current ? catalogue.get(current) : undefined;
  return { currentJob: currentJob ? jobCard(currentJob) : null, paths: result };
});

export async function targetJobStatus(ctx: OperationContext, personId: Id, ref: string) {
  const id = Id.schema.safeParse(ref).data;
  if (!id) return null;
  const date = careerToday(ctx);
  const job = (await jobCatalogue(ctx, { on: date })).find(job => job.id === id);
  if (!job) return null;
  const relationships = await relationshipFacts(ctx, { personIds: [personId], on: date });
  return { label: job.title, met: relationships.some(relationship => relationship.jobId === id) };
}
