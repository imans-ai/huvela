/**
 * The civil identity of a Person: legal name and parts, social name, sex as in documents, marital
 * status, nationalities, education level, birth date and place and parents' names, with the pack
 * fields in `pack_data`; a Timeline, because a name change carries a date in filings.
 *
 * HR changes it directly (a Change from a date) or corrects what was recorded (a Correction, with
 * its reason, keeping the earlier value); the employee's request policy routes through the same
 * write. Birth data and parents' names change only by Correction. Every read goes through the
 * access module: a reader without `personal_identity` gets the derived names (`directory`) and
 * nothing of the civil identity itself.
 */
import { and, asc, eq, gt, isNull, lte, or, sql } from 'drizzle-orm';
import { catalogItems } from '../../../../kernel/catalog';
import { type CommandContext, type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { type Instant, LocalDate } from '../../../../kernel/time';
import { type Origin, defineTimeline } from '../../../../kernel/timeline';
import { maritalStatus } from './catalogs';
import { cleanName, derivedNames } from './domain/names';
import { notFound, refuse } from './errors';
import { defaultCountry, identityFor } from './identity';
import { personKind, personToday } from './kinds';
import type { PersonFieldGroup } from './ports';
import { readAboutPersons } from './reach';
import { type PackDataByPack, SEX_IN_DOCUMENTS, type SexInDocuments, peopleCivilIdentity, peoplePerson } from './schema';

/** The civil identity over time. Audit actions `people.civil_identity.changed` and `.corrected`. */
export const civilIdentityTimeline = defineTimeline({
  name: 'people.civil_identity',
  table: peopleCivilIdentity,
  subject: personKind,
  anchors: (_ctx, personId) => ({ personId }),
});

const GROUP: PersonFieldGroup = 'civil_identity';
const COUNTRY = /^[A-Z]{2}$/;
const MAX_NAME = 300;

/** What a civil identity holds, as a form sends it. Empty optional values are `null`. */
export interface CivilIdentityValues {
  readonly legalName: string;
  readonly givenNames?: string | null;
  readonly familyNames?: string | null;
  readonly socialName?: string | null;
  readonly socialGivenNames?: string | null;
  readonly socialFamilyNames?: string | null;
  readonly sex?: SexInDocuments | null;
  readonly maritalStatus?: string | null;
  readonly nationalities?: readonly string[];
  readonly educationLevel?: string | null;
  readonly birthDate?: LocalDate | null;
  readonly birthPlace?: string | null;
  readonly birthCountry?: string | null;
  readonly parentNames?: readonly string[];
  /** Pack fields, keyed by pack code: only the pack serving the Person, with the fields its schema declares. */
  readonly packData?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

/** One civil identity as read, every field possibly removed by the access projection. */
export interface CivilIdentityView {
  readonly rowId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  readonly kind: 'change' | 'correction';
  readonly reason: string | null;
  readonly recordedAt: Instant;
  readonly supersededAt: Instant | null;
  readonly legalName?: string;
  readonly givenNames?: string | null;
  readonly familyNames?: string | null;
  readonly socialName?: string | null;
  readonly socialGivenNames?: string | null;
  readonly socialFamilyNames?: string | null;
  readonly sex?: SexInDocuments | null;
  readonly maritalStatus?: string | null;
  readonly nationalities?: readonly string[];
  readonly educationLevel?: string | null;
  readonly birthDate?: LocalDate | null;
  readonly birthPlace?: string | null;
  readonly birthCountry?: string | null;
  readonly parentNames?: readonly string[];
  readonly packData?: PackDataByPack;
  readonly shortName?: string;
  readonly formalName?: string;
  readonly sortName?: string;
}

/** Fields that only a Correction may change. */
const CORRECTION_ONLY = ['birthDate', 'birthPlace', 'birthCountry', 'parentNames'] as const;

type Stored = Omit<typeof peopleCivilIdentity.$inferInsert, 'id' | 'organizationId' | 'createdAt' | 'subjectId' | 'validFrom' | 'validTo'
  | 'recordedAt' | 'recordedBy' | 'kind' | 'reason' | 'supersededAt' | 'supersededBy' | 'movementId' | 'importRunId'>;

const text = (value: string | null | undefined, field: string, max = MAX_NAME): string | null => {
  const cleaned = cleanName(value);
  if (cleaned !== null && cleaned.length > max) throw refuse('invalid_input', 'too_long', [field]);
  return cleaned;
};

async function checkCode(ctx: OperationContext, kind: string, code: string | null, field: string, on: LocalDate): Promise<string | null> {
  if (code === null) return null;
  const offered = await catalogItems(ctx, { kind, on });
  if (!offered.items.some(item => item.code === code)) throw refuse('invalid_input', 'unknown_code', [field]);
  return code;
}

/** Validates the pack fields against the schema of the pack serving the Person, and stamps the schema version. */
async function packDataOf(ctx: OperationContext, input: CivilIdentityValues['packData'], on: LocalDate): Promise<PackDataByPack> {
  const out: Record<string, { version: number; data: Record<string, unknown> }> = {};
  const entries = Object.entries(input ?? {}).filter(([, data]) => Object.keys(data).length > 0);
  if (entries.length === 0) return out;
  const serving = identityFor(await defaultCountry(ctx), on);
  for (const [pack, data] of entries) {
    const schema = pack === serving.pack ? serving.port.packData.find(item => item.group === GROUP) : undefined;
    if (!schema) throw refuse('invalid_input', 'pack_data_not_declared', ['packData', pack]);
    const issues = schema.check(data);
    if (issues.length > 0) throw refuse('invalid_input', 'pack_data_invalid', ['packData', pack, issues[0]!.field]);
    out[pack] = { version: schema.version, data: { ...data } };
  }
  return out;
}

/**
 * Checks and shapes the values of a write, with the derived names. Exported inside the area for the
 * import's plan, which checks a row before anything is written.
 */
export async function storedValues(ctx: OperationContext, values: CivilIdentityValues, on: LocalDate): Promise<Stored> {
  const legalName = text(values.legalName, 'legalName');
  if (legalName === null) throw refuse('invalid_input', 'legal_name_required', ['legalName']);
  if (values.sex && !(SEX_IN_DOCUMENTS as readonly string[]).includes(values.sex)) throw refuse('invalid_input', 'unknown_code', ['sex']);
  const nationalities = [...new Set((values.nationalities ?? []).map(code => code.trim().toUpperCase()))];
  if (nationalities.some(code => !COUNTRY.test(code))) throw refuse('invalid_input', 'country_code', ['nationalities']);
  const birthCountry = values.birthCountry ? values.birthCountry.trim().toUpperCase() : null;
  if (birthCountry !== null && !COUNTRY.test(birthCountry)) throw refuse('invalid_input', 'country_code', ['birthCountry']);
  const birthDate = values.birthDate ? LocalDate.parse(values.birthDate) : null;
  if (birthDate !== null && LocalDate.compare(birthDate, personToday(ctx)) > 0) throw refuse('invalid_input', 'birth_in_future', ['birthDate']);
  const names = {
    legalName,
    givenNames: text(values.givenNames, 'givenNames'),
    familyNames: text(values.familyNames, 'familyNames'),
    socialName: text(values.socialName, 'socialName'),
    socialGivenNames: text(values.socialGivenNames, 'socialGivenNames'),
    socialFamilyNames: text(values.socialFamilyNames, 'socialFamilyNames'),
  };
  if ((names.socialGivenNames || names.socialFamilyNames) && !names.socialName) throw refuse('invalid_input', 'social_parts_without_name', ['socialName']);
  return {
    ...names,
    sex: values.sex ?? null,
    maritalStatus: await checkCode(ctx, maritalStatus.key, text(values.maritalStatus, 'maritalStatus', 64), 'maritalStatus', on),
    nationalities,
    educationLevel: await checkCode(ctx, 'people.education_level', text(values.educationLevel, 'educationLevel', 64), 'educationLevel', on),
    birthDate,
    birthPlace: text(values.birthPlace, 'birthPlace'),
    birthCountry,
    parentNames: (values.parentNames ?? []).map((name, index) => text(name, `parentNames.${index}`)).filter((name): name is string => name !== null),
    packData: await packDataOf(ctx, values.packData, on),
    ...derivedNames(names),
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Writes the civil identity: a Change from `from`, or a Correction of what was recorded from `from`
 * (with its reason). The caller authorized the write and raises the Person's version.
 */
export async function writeCivilIdentity(
  ctx: CommandContext,
  input: { personId: Id; kind: 'change' | 'correction'; from: LocalDate; values: CivilIdentityValues; reason?: string | null; origin?: Origin },
): Promise<void> {
  const from = LocalDate.parse(input.from);
  const value = await storedValues(ctx, input.values, from);
  const reason = input.reason?.trim() || undefined;
  if (input.kind === 'correction') {
    if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
    await civilIdentityTimeline.correct(ctx, { subjectId: input.personId, from, value, reason, ...(input.origin ? { origin: input.origin } : {}) });
    return;
  }
  const current = await civilIdentityTimeline.at(ctx, { subjectId: input.personId, date: from });
  if (current.state === 'known') {
    const changed = CORRECTION_ONLY.filter(field => !same(current.value[field], value[field]));
    if (changed.length > 0) throw refuse('domain_rule_violated', 'correction_only', [changed[0]!]);
  }
  await civilIdentityTimeline.change(ctx, { subjectId: input.personId, from, value, ...(reason ? { reason } : {}), ...(input.origin ? { origin: input.origin } : {}) });
}

const VIEW_COLUMNS = {
  rowId: peopleCivilIdentity.id,
  from: peopleCivilIdentity.validFrom,
  to: peopleCivilIdentity.validTo,
  kind: peopleCivilIdentity.kind,
  reason: peopleCivilIdentity.reason,
  recordedAt: peopleCivilIdentity.recordedAt,
  supersededAt: peopleCivilIdentity.supersededAt,
  legalName: peopleCivilIdentity.legalName,
  givenNames: peopleCivilIdentity.givenNames,
  familyNames: peopleCivilIdentity.familyNames,
  socialName: peopleCivilIdentity.socialName,
  socialGivenNames: peopleCivilIdentity.socialGivenNames,
  socialFamilyNames: peopleCivilIdentity.socialFamilyNames,
  sex: peopleCivilIdentity.sex,
  maritalStatus: peopleCivilIdentity.maritalStatus,
  nationalities: peopleCivilIdentity.nationalities,
  educationLevel: peopleCivilIdentity.educationLevel,
  birthDate: peopleCivilIdentity.birthDate,
  birthPlace: peopleCivilIdentity.birthPlace,
  birthCountry: peopleCivilIdentity.birthCountry,
  parentNames: peopleCivilIdentity.parentNames,
  packData: peopleCivilIdentity.packData,
  shortName: peopleCivilIdentity.shortName,
  formalName: peopleCivilIdentity.formalName,
  sortName: peopleCivilIdentity.sortName,
};

/** A row as the query returns it, before the projection. */
interface RawRow {
  readonly id: Id;
  readonly [field: string]: unknown;
}

export interface CivilIdentityRead {
  readonly personId: Id;
  readonly on: LocalDate;
  /** The Person's version, for `If-Match` on a change. */
  readonly version: number;
  /** The civil identity in force on `on`, or `unknown` with the date it is known from. */
  readonly current: CivilIdentityView | { readonly state: 'unknown'; readonly knownFrom: LocalDate | null };
  /** Every row believed now, by date; with `includeSuperseded`, also the rows corrected or closed, oldest recording first. */
  readonly history: readonly CivilIdentityView[];
  readonly superseded: readonly CivilIdentityView[];
  /** Fields the viewer may not read (removed from every row). */
  readonly hidden: readonly string[];
}

/**
 * The civil identity of a Person on a date, with its history, through the access module. A Person
 * outside the viewer's population is `not_found`.
 */
export const civilIdentity = defineQuery('people.civilIdentity', async (ctx, input: { personId: Id; on?: LocalDate | null; includeSuperseded?: boolean }): Promise<CivilIdentityRead> => {
  const on = input.on ? LocalDate.parse(input.on) : personToday(ctx);
  const rows = await readAboutPersons<RawRow>(ctx, {
    capability: 'huvela.people.view',
    tables: peopleCivilIdentity,
    describe: { personId: input.personId },
    query: ({ reached, access }) => ctx.tx.select({ id: peoplePerson.id, version: peoplePerson.version, ...VIEW_COLUMNS, ...access })
      .from(peoplePerson)
      .leftJoin(peopleCivilIdentity, and(
        eq(peopleCivilIdentity.organizationId, peoplePerson.organizationId),
        eq(peopleCivilIdentity.subjectId, peoplePerson.id),
        input.includeSuperseded ? undefined : isNull(peopleCivilIdentity.supersededAt),
      ))
      .where(and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, input.personId), reached))
      .orderBy(asc(peopleCivilIdentity.validFrom), asc(peopleCivilIdentity.recordedAt)) as unknown as Promise<RawRow[]>,
  });
  if (rows.length === 0) throw notFound('person');
  const hidden = rows[0]!.accessHidden;
  const views = rows.filter(row => row.rowId).map(row => Object.fromEntries(Object.entries(row).filter(([key]) => !['id', 'version', 'accessHidden'].includes(key))) as unknown as CivilIdentityView);
  const history = views.filter(view => view.supersededAt === null);
  const superseded = views.filter(view => view.supersededAt !== null).sort((a, b) => (a.recordedAt < b.recordedAt ? -1 : 1));
  const current = history.find(view => LocalDate.compare(view.from, on) <= 0 && (view.to === null || LocalDate.compare(on, view.to) < 0));
  return {
    personId: input.personId,
    on,
    version: rows[0]!.version as number,
    current: current ?? { state: 'unknown', knownFrom: history[0]?.from ?? null },
    history,
    superseded,
    hidden,
  };
});

/** The believed civil identity rows in force on a date, as a join condition on `people_person`. */
export function civilIdentityOn(on: LocalDate) {
  return and(
    eq(peopleCivilIdentity.organizationId, peoplePerson.organizationId),
    eq(peopleCivilIdentity.subjectId, peoplePerson.id),
    isNull(peopleCivilIdentity.supersededAt),
    lte(peopleCivilIdentity.validFrom, on),
    or(isNull(peopleCivilIdentity.validTo), gt(peopleCivilIdentity.validTo, on)),
  );
}

/**
 * The believed row in force on a date, or else the latest believed row: what lists, names and
 * pickers show for "the Person's name now", so a Person whose identity starts tomorrow still has a
 * name today.
 */
export function civilIdentityNow(on: LocalDate) {
  return and(
    eq(peopleCivilIdentity.organizationId, peoplePerson.organizationId),
    eq(peopleCivilIdentity.subjectId, peoplePerson.id),
    isNull(peopleCivilIdentity.supersededAt),
    sql`${peopleCivilIdentity.id} = (
      select "ci"."id" from ${peopleCivilIdentity} as "ci"
      where "ci"."organization_id" = ${peoplePerson.organizationId} and "ci"."subject_id" = ${peoplePerson.id} and "ci"."superseded_at" is null
      order by ("ci"."valid_from" <= ${on} and ("ci"."valid_to" is null or "ci"."valid_to" > ${on})) desc, "ci"."valid_from" desc
      limit 1)`,
  );
}

export interface ChangeCivilIdentityInput {
  readonly personId: Id;
  /** `change`: holds from `from`; `correction`: replaces what was recorded from `from`, with a reason. */
  readonly kind: 'change' | 'correction';
  readonly from: LocalDate;
  readonly values: CivilIdentityValues;
  readonly reason?: string | null;
}
