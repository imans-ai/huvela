/**
 * The shapes the equipment routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: the entry point checks every rule.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { Instant, LocalDate } from '../../../kernel/time';
import { ASSET_STATES, CONDITIONS, OCCURRENCE_KINDS, OCCURRENCE_OUTCOMES, TRACKINGS } from './domain/model';

const flag = z.enum(['true', 'false']).optional().transform(value => value === 'true');
const note = (max: number) => z.string().trim().max(max).nullish();
const ids = z.array(Id.schema).max(50);

export const nothing = z.object({});
export const byId = z.object({ id: Id.schema });

export const assetTypesQuery = z.object({ includeInactive: flag });

export const assetTypeInput = z.object({
  id: Id.schema.nullish(),
  code: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(120),
  tracking: z.enum(TRACKINGS),
  classification: z.enum(['ordinary', 'protective']).optional(),
  returnable: z.boolean().optional(),
  termRequired: z.boolean().optional(),
  inspectionOnReturn: z.boolean().optional(),
  requiresApproval: z.boolean().optional(),
  custodianPersonId: Id.schema.nullish(),
  active: z.boolean().optional(),
});

export const assetInput = z.object({
  id: Id.schema.nullish(),
  assetTypeId: Id.schema,
  tag: z.string().trim().min(1).max(60),
  serialNumber: note(120),
  model: note(120),
  legalEntityId: Id.schema,
  establishmentId: Id.schema.nullish(),
  workLocationId: Id.schema.nullish(),
  notes: note(500),
  state: z.literal('available').nullish(),
});

export const retireInput = z.object({ id: Id.schema, reason: z.string().trim().min(1).max(500) });

export const inventoryQuery = z.object({
  assetTypeId: Id.schema.optional(),
  state: z.enum(ASSET_STATES).optional(),
  legalEntityId: Id.schema.optional(),
  workLocationId: Id.schema.optional(),
  search: z.string().trim().max(120).optional(),
});

const predicates = z.object({
  legalEntityIds: ids.optional(),
  establishmentIds: ids.optional(),
  workLocationIds: ids.optional(),
  unitIds: ids.optional(),
  jobIds: ids.optional(),
  arrangements: z.array(z.enum(['on_site', 'hybrid', 'remote'])).max(3).optional(),
  relationshipKinds: z.array(z.string().max(40)).max(10).optional(),
  workerCategories: z.array(z.string().max(60)).max(30).optional(),
});

const kitLine = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('asset_type'), assetTypeId: Id.schema, quantity: z.number().int().min(1).max(50) }),
  z.object({ kind: z.literal('work_resource'), workResourceId: Id.schema, level: z.string().trim().min(1).max(60) }),
]);

export const kitInput = z.object({
  id: Id.schema.nullish(),
  name: z.string().trim().min(1).max(120),
  predicates: predicates.nullish(),
  lines: z.array(kitLine).min(1).max(50),
  active: z.boolean().optional(),
});

export const kitsQuery = z.object({ includeInactive: flag });
export const kitForQuery = z.object({ relationshipId: Id.schema, date: LocalDate.schema });
export const reconcileQuery = z.object({ relationshipId: Id.schema, date: LocalDate.schema, toRelationshipId: Id.schema.optional() });

export const addProvisionInput = z.object({ relationshipId: Id.schema, assetTypeId: Id.schema, quantity: z.number().int().min(1).max(50) });
export const reserveInput = z.object({ provisionId: Id.schema, assetId: Id.schema, until: LocalDate.schema.nullish() });
export const waiveInput = z.object({ provisionId: Id.schema, reason: z.string().trim().min(1).max(500) });
export const claimProvisionInput = z.object({ provisionId: Id.schema });

const holder = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('relationship'), relationshipId: Id.schema }),
  z.object({ kind: z.literal('work_location'), workLocationId: Id.schema, responsibleRelationshipId: Id.schema.nullish() }),
]);

export const deliveryInput = z.object({
  holder,
  reason: z.literal('recatalogued').optional(),
  lines: z.array(z.object({
    provisionId: Id.schema.nullish(),
    assetId: Id.schema.nullish(),
    assetTypeId: Id.schema.nullish(),
    quantity: z.number().int().min(1).max(50).nullish(),
    conditionOut: z.enum(CONDITIONS),
    accessories: note(300),
    expectedReturn: LocalDate.schema.nullish(),
    evidenceDocumentIds: ids.optional(),
  })).min(1).max(50),
  place: note(200),
  deliveredAt: Instant.schema.nullish(),
});

const upload = z.object({ name: z.string().trim().min(1).max(200), content: z.string().min(1) });
export const signedTermInput = z.object({ deliveryId: Id.schema, file: upload, signedOn: LocalDate.schema.optional() });

const returnDetails = z.object({
  custodyId: Id.schema,
  quantity: z.number().int().min(1).max(500).nullish(),
  notes: note(1000),
  evidenceDocumentIds: ids.optional(),
  inspectorPersonId: Id.schema.nullish(),
  receivedAt: Instant.schema.nullish(),
});
export const returnInput = returnDetails.extend({
  reason: z.enum(['returned', 'recatalogued']).optional(),
  condition: z.enum(CONDITIONS).nullish(),
});

export const carryOverInput = z.object({ custodyId: Id.schema, toRelationshipId: Id.schema, expectedReturn: LocalDate.schema.nullish() });
export const requestReturnInput = z.object({ relationshipId: Id.schema, custodyIds: ids.min(1), dueOn: LocalDate.schema });
export const dispatchInput = z.object({ returnDueId: Id.schema, trackingReference: z.string().trim().min(1).max(120) });
export const claimReturnInput = z.object({ returnDueId: Id.schema });

export const requestItemInput = z.object({
  relationshipId: Id.schema,
  assetTypeId: Id.schema,
  quantity: z.number().int().min(1).max(20).nullish(),
  justification: z.string().trim().min(1).max(1000),
  replacesCustodyId: Id.schema.nullish(),
});
export const withdrawRequestInput = z.object({ requestId: Id.schema });

export const occurrenceInput = z.object({
  custodyId: Id.schema,
  kind: z.enum(OCCURRENCE_KINDS),
  occurredOn: LocalDate.schema,
  description: z.string().trim().min(1).max(2000),
  evidenceDocumentIds: ids.optional(),
});
export const resolveInput = z.object({ occurrenceId: Id.schema, outcome: z.enum(OCCURRENCE_OUTCOMES), note: note(1000) });
export const chargeInput = z.object({
  occurrenceId: Id.schema,
  reason: z.string().trim().min(1).max(1000),
  workerAccount: note(4000),
  evidenceDocumentIds: ids.optional(),
});

export const queueQuery = z.object({ legalEntityId: Id.schema.optional(), mine: flag });
export const custodiesQuery = z.object({ relationshipId: Id.schema.optional(), personId: Id.schema.optional(), includeClosed: flag });
export const settingsInput = z.object({ graceDays: z.number().int().min(0).max(365), shippingInstructions: note(2000) });
