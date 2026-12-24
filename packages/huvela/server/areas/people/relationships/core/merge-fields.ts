/**
 * The employment Merge Fields: what a Document Template of the `documents` kernel may say about the
 * Employment Relationship it is generated for, so that a letter such as an employment certificate
 * is filled from the record and never typed. The Person's name and the Legal Entity's legal name
 * are the kernel's own fields (`person.name`, `legal_entity.name`); pay fields are payroll's.
 *
 * | Key | Value |
 * | --- | --- |
 * | `employment.registration_number` | the Registration Number |
 * | `employment.kind` | the Relationship Kind, in the document's language |
 * | `employment.start_date` | the first day (ISO 8601, as `document.date`) |
 * | `employment.end_date` | the last day, empty while open-ended |
 * | `employment.job_title` | the Job's title |
 * | `employment.unit` | the organisational unit's name |
 * | `employment.establishment` | the Establishment's name |
 * | `employment.weekly_hours` | the contracted weekly hours (`44`, `37.5`) |
 *
 * Hidden: the day the facts are read on (today, or the last day of a relationship that has ended,
 * or the first day of one that has not started); which fact group holds each fact; a fact that is
 * unknown on that day gives an empty value, never a guess. Every field is of class `employment`.
 */
import { and, eq } from 'drizzle-orm';
import { type MergeField, defineMergeField } from '../../../../kernel/documents';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { getEstablishment } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { resolveStructure } from '../../../org';
import type { RelationshipKind } from './domain/traits';
import { relationshipToday } from './kinds';
import { facts } from './reads';
import { peopleRelationship } from './schema';

type Resolve = NonNullable<MergeField['resolve']>;
/** Whom the Document is about, as `documents` gives it to a resolver. */
type MergeContext = Parameters<Resolve>[1];

/** The Relationship Kinds as a letter names them, by language. */
const KIND_LABELS: Readonly<Record<'pt' | 'en' | 'es', Readonly<Record<RelationshipKind, string>>>> = {
  pt: { employee: 'empregado', intern: 'estagiário', officer: 'administrador', contractor: 'prestador de serviços', external_worker: 'trabalhador externo' },
  en: { employee: 'employee', intern: 'intern', officer: 'officer', contractor: 'contractor', external_worker: 'external worker' },
  es: { employee: 'empleado', intern: 'becario', officer: 'administrador', contractor: 'contratista', external_worker: 'trabajador externo' },
};

const kindLabel = (kind: RelationshipKind, language: string): string => {
  const primary = language.toLowerCase().split('-')[0];
  const labels = primary === 'pt' || primary === 'es' ? KIND_LABELS[primary] : KIND_LABELS.en;
  return labels[kind];
};

/** The relationship's record and the day its facts are read on. */
async function relationshipOf(ctx: OperationContext, context: MergeContext) {
  const id = context.anchors.relationshipId;
  if (!id) return null;
  const [row] = await ctx.tx.select({
    id: peopleRelationship.id,
    kind: peopleRelationship.kind,
    registrationNumber: peopleRelationship.registrationNumber,
    startDate: peopleRelationship.startDate,
    endDate: peopleRelationship.endDate,
  }).from(peopleRelationship).where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, id)));
  if (!row) return null;
  const today = relationshipToday(ctx);
  const on = LocalDate.compare(today, row.startDate) < 0 ? row.startDate : row.endDate && LocalDate.compare(row.endDate, today) < 0 ? row.endDate : today;
  return { ...row, on };
}

/** The value of one fact group on the relationship's reading day, or `null` when it is not known. */
async function groupValue<V>(ctx: OperationContext, context: MergeContext, group: string): Promise<V | null> {
  const relationship = await relationshipOf(ctx, context);
  if (!relationship) return null;
  const reading = (await facts(ctx, { relationshipId: relationship.id, date: relationship.on, groups: [group] })).groups[group];
  return reading?.state === 'known' ? reading.value as V : null;
}

const field = (key: string, resolve: Resolve): MergeField => defineMergeField({
  key: `employment.${key}`,
  labelKey: `huvela.people.contributions.merge_fields.${key}`,
  dataClass: 'employment',
  resolve,
});

/** The Merge Fields registered with `documents` by the group's registration. */
export const employmentMergeFields: readonly MergeField[] = [
  field('registration_number', async (ctx, context) => (await relationshipOf(ctx, context))?.registrationNumber ?? ''),
  field('kind', async (ctx, context) => {
    const relationship = await relationshipOf(ctx, context);
    return relationship ? kindLabel(relationship.kind, context.language) : '';
  }),
  field('start_date', async (ctx, context) => (await relationshipOf(ctx, context))?.startDate ?? ''),
  field('end_date', async (ctx, context) => (await relationshipOf(ctx, context))?.endDate ?? ''),
  field('job_title', async (ctx, context) => {
    const relationship = await relationshipOf(ctx, context);
    const assignment = await groupValue<{ jobId?: Id }>(ctx, context, 'assignment');
    if (!relationship || !assignment?.jobId) return '';
    const jobId = assignment.jobId;
    return (await resolveStructure(ctx, { on: relationship.on, jobIds: [jobId] })).jobs[jobId]?.label ?? '';
  }),
  field('unit', async (ctx, context) => {
    const relationship = await relationshipOf(ctx, context);
    const assignment = await groupValue<{ unitId?: Id }>(ctx, context, 'assignment');
    if (!relationship || !assignment?.unitId) return '';
    const unitId = assignment.unitId;
    return (await resolveStructure(ctx, { on: relationship.on, unitIds: [unitId] })).units[unitId]?.label ?? '';
  }),
  field('establishment', async (ctx, context) => {
    const relationship = await relationshipOf(ctx, context);
    const setting = await groupValue<{ establishmentId?: Id }>(ctx, context, 'work_setting');
    if (!relationship || !setting?.establishmentId) return '';
    const establishment = await getEstablishment(ctx, { id: setting.establishmentId, on: relationship.on });
    return establishment.attributes?.name ?? '';
  }),
  field('weekly_hours', async (ctx, context) => (await groupValue<{ weeklyHours?: string | null }>(ctx, context, 'contract_terms'))?.weeklyHours ?? ''),
];
