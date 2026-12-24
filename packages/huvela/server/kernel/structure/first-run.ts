/**
 * The first run (ADR 0004): a customer with one company and one site answers a few questions and
 * gets one Legal Entity and its head-office Establishment; nothing else about structure needs
 * configuring, and every picker stays hidden while there is only one choice. Also the small reads
 * the screens need: whether the first run is due, and the choices for pickers.
 */
import { asc, eq } from 'drizzle-orm';
import { type OperationContext, defineCommand, defineQuery } from '../http';
import type { Id } from '../ids';
import type { LocalDate } from '../time';
import { type EstablishmentView, canRegisterWithTaxId, createEstablishment, establishmentAttributesTimeline } from './establishments';
import { activeOn, todayIn } from './kinds';
import {
  type LegalEntityInput, type LegalEntityView, createLegalEntity, findLegalEntity, hasLegalEntity,
} from './legal-entities';
import { identifierChoices, refuse } from './rules';
import { type Address, establishment, legalEntity, workLocation } from './schema';

export interface FirstRunInput extends LegalEntityInput {
  readonly establishment?: {
    /** The trade name, else the legal name, when left out. */
    readonly name?: string | null;
    /** The Legal Entity's tax identifier when left out and the country allows it for an Establishment. */
    readonly registrationKind?: string | null;
    readonly registrationNumber?: string | null;
    readonly address?: Address | null;
    readonly subdivision?: string | null;
    readonly municipalityCode?: string | null;
    readonly openedOn?: LocalDate | null;
  };
}

export interface FirstRunResult {
  readonly legalEntity: LegalEntityView;
  readonly establishment: EstablishmentView;
}

/**
 * Creates the Organization's first Legal Entity and its head-office Establishment from a few
 * answers, with single-site defaults (the Establishment takes the company's name, tax identifier and
 * time zone). Refused once any Legal Entity exists.
 */
export const firstRun = defineCommand('structure.firstRun', async (ctx, input: FirstRunInput): Promise<FirstRunResult> => {
  if (await hasLegalEntity(ctx)) throw refuse('domain_rule_violated', 'already_set_up', null);
  const { establishment: site = {}, ...company } = input;
  const created = await createLegalEntity(ctx, company);
  const entity = await findLegalEntity(ctx, created.id);
  const registrationNumber = site.registrationNumber?.trim() || (canRegisterWithTaxId(entity) ? entity.taxId : null);
  if (!registrationNumber) throw refuse('invalid_input', 'required', ['establishment', 'registrationNumber']);
  const place = await createEstablishment(ctx, {
    legalEntityId: entity.id,
    registrationKind: site.registrationKind ?? (site.registrationNumber ? null : entity.taxIdKind),
    registrationNumber,
    headOffice: true,
    openedOn: site.openedOn ?? null,
    name: site.name?.trim() || created.displayName,
    address: site.address ?? null,
    subdivision: site.subdivision ?? null,
    municipalityCode: site.municipalityCode ?? null,
  });
  return { legalEntity: created, establishment: place };
});

export interface StructureStatus {
  /** No Legal Entity exists yet: the first-run screen is the way in. */
  readonly needsFirstRun: boolean;
  readonly legalEntities: number;
  readonly establishments: number;
  readonly workLocations: number;
}

/** How far the Organization's structure is set up. */
export const structureStatus = defineQuery('structure.status', async (ctx, _input: Record<string, never>): Promise<StructureStatus> => {
  const choices = await choicesOf(ctx);
  return {
    needsFirstRun: !(await hasLegalEntity(ctx)),
    legalEntities: choices.legalEntities.length,
    establishments: choices.establishments.length,
    workLocations: choices.workLocations.length,
  };
});

export interface StructureChoices {
  readonly legalEntities: readonly { id: Id; name: string; country: string }[];
  readonly establishments: readonly { id: Id; legalEntityId: Id; name: string; headOffice: boolean }[];
  readonly workLocations: readonly { id: Id; establishmentId: Id | null; name: string; kind: string }[];
}

/** What pickers offer: the Legal Entities, Establishments and Work Locations in use today. */
export const structureChoices = defineQuery('structure.choices', async (ctx, _input: Record<string, never>): Promise<StructureChoices> => choicesOf(ctx));

async function choicesOf(ctx: OperationContext): Promise<StructureChoices> {
  const organization = ctx.organization.id;
  const entities = await ctx.tx.select().from(legalEntity)
    .where(eq(legalEntity.organizationId, organization))
    .orderBy(asc(legalEntity.legalName));
  const zones = new Map(entities.map(row => [row.id, row.timeZone]));
  const todayOf = (legalEntityId: Id) => todayIn(ctx, zones.get(legalEntityId)!);
  const sites = (await ctx.tx.select().from(establishment)
    .where(eq(establishment.organizationId, organization))
    .orderBy(asc(establishment.registrationNumber)))
    .filter(row => activeOn(row.deactivatedOn, todayOf(row.legalEntityId)) && row.openedOn <= todayOf(row.legalEntityId));
  const names = new Map<Id, string>();
  for (const row of sites) {
    const reading = await establishmentAttributesTimeline.at(ctx, { subjectId: row.id, date: todayOf(row.legalEntityId) });
    names.set(row.id, reading.state === 'known' ? reading.value.name : row.registrationNumber);
  }
  const siteIds = new Set(sites.map(row => row.id));
  const places = await ctx.tx.select().from(workLocation)
    .where(eq(workLocation.organizationId, organization))
    .orderBy(asc(workLocation.name));
  return {
    legalEntities: entities
      .filter(row => activeOn(row.deactivatedOn, todayIn(ctx, row.timeZone)))
      .map(row => ({ id: row.id, name: row.tradeName ?? row.legalName, country: row.country })),
    establishments: sites
      .map(row => ({ id: row.id, legalEntityId: row.legalEntityId, name: names.get(row.id)!, headOffice: row.headOffice }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    workLocations: places
      .filter(row => (row.establishmentId === null || siteIds.has(row.establishmentId)) && row.deactivatedOn === null)
      .map(row => ({ id: row.id, establishmentId: row.establishmentId, name: row.name, kind: row.kind })),
  };
}

export interface IdentifierChoicesView {
  readonly country: string;
  readonly legalEntity: readonly { code: string; labelKey: string }[];
  readonly establishment: readonly { code: string; labelKey: string }[];
}

/** The identifier kinds a form offers for a country, from its pack. */
export const identifierKindsFor = defineQuery('structure.identifierKinds', async (_ctx, input: { country: string }): Promise<IdentifierChoicesView> => {
  const holder = { country: input.country.trim().toUpperCase() };
  return { country: holder.country, legalEntity: identifierChoices(holder, 'legal_entity'), establishment: identifierChoices(holder, 'establishment') };
});
