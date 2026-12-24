/**
 * The gates an instrument passes before it is applied:
 *
 * - **Rights**: recorded, covering application, and a licence not past its last day.
 * - **Translation**: a locale is offered only when it is the instrument's source language or its
 *   translation has a recorded review; until then the instrument does not exist in that locale.
 * - **Classification and professional**: asked of the Country Pack of every Legal Entity the Person
 *   is employed by today (`assessments.applicationRules`); in Brazil an unclassified instrument is
 *   refused, and a psychological test needs a named professional with a recorded registration.
 *
 * Internal to the area: `catalogue`, `offer`, `start` and `accept` call `refusalFor`, and the
 * administration list shows `gatesOf` as a checklist.
 */
import { and, desc, eq } from 'drizzle-orm';
import { HuvelaError } from '../../kernel/errors';
import { portFor } from '../../kernel/country';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { people } from '../../kernel/people-port';
import { getLegalEntity, listLegalEntities } from '../../kernel/structure';
import type { LocalDate } from '../../kernel/time';
import { type ApplicationCheck, type ApplicationRefusal, type ClassificationRule, UNCLASSIFIED, applicationRulesPort } from './ports';
import type { assessmentsInstrumentVersion,
  AdministrationMode } from './schema';
import {
  assessmentsClassification, assessmentsProfessional, assessmentsTranslationReview,
} from './schema';

type VersionRow = typeof assessmentsInstrumentVersion.$inferSelect;
type ProfessionalRow = typeof assessmentsProfessional.$inferSelect;

/** Why an instrument cannot be applied to a Person now. */
export type GateRefusal
  = | ApplicationRefusal
    | 'rights_missing'
    | 'licence_expired'
    | 'locale_not_offered'
    | 'rules_unsupported';

/** The locales whose translation has a recorded review, with whether the review was the demo's. */
export async function reviewsOf(ctx: OperationContext, versionId: Id): Promise<ReadonlyMap<string, { reviewedOn: LocalDate; demo: boolean }>> {
  const rows = await ctx.tx.select({ locale: assessmentsTranslationReview.locale, reviewedOn: assessmentsTranslationReview.reviewedOn, demo: assessmentsTranslationReview.demo })
    .from(assessmentsTranslationReview)
    .where(and(eq(assessmentsTranslationReview.organizationId, ctx.organization.id), eq(assessmentsTranslationReview.instrumentVersionId, versionId)))
    .orderBy(desc(assessmentsTranslationReview.reviewedOn), desc(assessmentsTranslationReview.id));
  const byLocale = new Map<string, { reviewedOn: LocalDate; demo: boolean }>();
  for (const row of rows) if (!byLocale.has(row.locale)) byLocale.set(row.locale, { reviewedOn: row.reviewedOn, demo: row.demo });
  return byLocale;
}

/** The locales an instrument version is offered in: its source language and every reviewed translation. */
export async function offeredLocales(ctx: OperationContext, version: VersionRow): Promise<string[]> {
  const reviewed = await reviewsOf(ctx, version.id);
  return version.locales.filter(entry => entry.status === 'source' || reviewed.has(entry.locale)).map(entry => entry.locale);
}

/** The rights gate alone. */
export function rightsRefusal(version: VersionRow, today: LocalDate): GateRefusal | null {
  if (!version.rights.apply) return 'rights_missing';
  if (version.rights.basis === 'licence' && (version.rights.validUntil === null || version.rights.validUntil < today)) return 'licence_expired';
  return null;
}

export interface ClassificationView {
  readonly status: string;
  readonly reference: string | null;
  readonly authorisedModes: readonly AdministrationMode[];
  readonly recordedOn: LocalDate;
  readonly demo: boolean;
}

/** An instrument's latest classification in a country, or none. */
export async function classificationOf(ctx: OperationContext, instrumentId: Id, country: string): Promise<ClassificationView | null> {
  const [row] = await ctx.tx.select().from(assessmentsClassification)
    .where(and(
      eq(assessmentsClassification.organizationId, ctx.organization.id),
      eq(assessmentsClassification.instrumentId, instrumentId),
      eq(assessmentsClassification.country, country),
    ))
    .orderBy(desc(assessmentsClassification.recordedAt), desc(assessmentsClassification.id))
    .limit(1);
  if (!row) return null;
  return { status: row.status, reference: row.reference, authorisedModes: row.authorisedModes, recordedOn: row.recordedOn, demo: row.demo };
}

/** The countries a Person is employed in today, through their relationships' Legal Entities. */
export async function countriesOf(ctx: OperationContext, personId: Id, today: LocalDate): Promise<string[]> {
  const relationships = await people(ctx).relationshipsOf(ctx, { personId, on: today });
  const countries = new Set<string>();
  for (const legalEntityId of new Set(relationships.map(item => item.legalEntityId))) {
    countries.add((await getLegalEntity(ctx, { id: legalEntityId })).country);
  }
  return [...countries].sort();
}

/** The countries of the Organization's Legal Entities, for the administration checklist. */
export async function organizationCountries(ctx: OperationContext): Promise<string[]> {
  return [...new Set((await listLegalEntities(ctx, {})).map(entity => entity.country))].sort();
}

/** The pack's classification rule for a country; `unsupported` when no pack answers the port. */
export function classificationRuleFor(country: string, today: LocalDate): ClassificationRule | null {
  return portFor({ country }, applicationRulesPort, today).classificationsRequired();
}

/** The professional row of an id, or none. */
export async function professionalById(ctx: OperationContext, id: Id | null): Promise<ProfessionalRow | null> {
  if (id === null) return null;
  const [row] = await ctx.tx.select().from(assessmentsProfessional)
    .where(and(eq(assessmentsProfessional.organizationId, ctx.organization.id), eq(assessmentsProfessional.id, id)));
  return row ?? null;
}

/**
 * Why this version cannot be applied to this Person in this locale today, or `null`: the rights,
 * the translation, then the pack of every country the Person is employed in. A Person employed
 * nowhere today is checked by the `generic` pack's rules.
 */
export async function refusalFor(ctx: OperationContext, input: {
  readonly instrumentId: Id;
  readonly version: VersionRow;
  readonly personId: Id;
  readonly locale: string | null;
  readonly professionalId: Id | null;
  readonly today: LocalDate;
}): Promise<GateRefusal | null> {
  const rights = rightsRefusal(input.version, input.today);
  if (rights) return rights;
  if (input.locale !== null && !(await offeredLocales(ctx, input.version)).includes(input.locale)) return 'locale_not_offered';
  const professional = await professionalById(ctx, input.professionalId);
  const countries = await countriesOf(ctx, input.personId, input.today);
  for (const country of countries.length > 0 ? countries : ['ZZ']) {
    let check: ApplicationCheck;
    try {
      const rules = portFor({ country }, applicationRulesPort, input.today);
      const rule = rules.classificationsRequired();
      const classification = rule === null ? null : await classificationOf(ctx, input.instrumentId, country);
      check = rules.checkApplication({
        classification: classification ? { status: classification.status, reference: classification.reference, authorisedModes: classification.authorisedModes } : null,
        professional: professional && professional.active
          ? { council: professional.council, region: professional.region, number: professional.number, verifiedOn: professional.verifiedOn }
          : null,
        mode: input.version.conditions.mode,
        feedback: input.version.feedback,
      });
    }
    catch (error) {
      if (HuvelaError.is(error, 'unsupported')) return 'rules_unsupported';
      throw error;
    }
    if (!check.allowed) return check.reason;
  }
  return null;
}

/** The checklist an administrator sees for an instrument version. */
export interface GatesView {
  readonly rights: 'recorded' | 'missing' | 'licence_expired';
  readonly offeredLocales: readonly string[];
  readonly reviews: readonly { readonly locale: string; readonly reviewedOn: LocalDate; readonly demo: boolean }[];
  /** One row per country of the Organization whose pack asks for a classification. */
  readonly classifications: readonly { readonly country: string; readonly status: string; readonly reference: string | null; readonly demo: boolean }[];
}

export async function gatesOf(ctx: OperationContext, instrumentId: Id, version: VersionRow, today: LocalDate): Promise<GatesView> {
  const rights = rightsRefusal(version, today);
  const reviews = await reviewsOf(ctx, version.id);
  const classifications = [];
  for (const country of await organizationCountries(ctx)) {
    let rule: ClassificationRule | null;
    try {
      rule = classificationRuleFor(country, today);
    }
    catch (error) {
      if (HuvelaError.is(error, 'unsupported')) continue;
      throw error;
    }
    if (rule === null) continue;
    const found = await classificationOf(ctx, instrumentId, country);
    classifications.push({ country, status: found?.status ?? UNCLASSIFIED, reference: found?.reference ?? null, demo: found?.demo ?? false });
  }
  let rightsState: GatesView['rights'] = 'recorded';
  if (rights !== null) rightsState = rights === 'licence_expired' ? 'licence_expired' : 'missing';
  return {
    rights: rightsState,
    offeredLocales: version.locales.filter(entry => entry.status === 'source' || reviews.has(entry.locale)).map(entry => entry.locale),
    reviews: [...reviews.entries()].map(([locale, review]) => ({ locale, ...review })),
    classifications,
  };
}
