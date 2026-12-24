/**
 * The Request Types of Movements (ADR 0007), registered with the approvals module from the group's
 * composition file. One per proposable Movement type and one for every Correction Movement; each
 * default route is one HR stage (holders of the HR generalist profile whose Grant covers the
 * relationship and carries `employment`), with the administrator profile as the fallback holder.
 * The requester and the person the Movement is about never decide; a one-person Organization
 * resolves through the recorded sole-authority decision.
 *
 * The facts conditions and scopes may use: the Movement type, its reason class, the Legal Entity,
 * the effective date, whether it is retroactive, the fact groups it changes and the unit it
 * assigns the relationship to (the destination of a transfer). Applying is the
 * effect of the approved case (`resolveMovement`), in the deciding transaction.
 */
import { type RequestType, type Resolution, type RouteDefinition, type StageDefinition, defineRequestType } from '../../../../kernel/approvals';
import type { CommandContext } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { getUnit } from '../../../org';
import { registeredFactGroups } from '../../relationships/core/ports';
import { movementKind } from '../../relationships/core/kinds';
import { CORRECTION_REQUEST, PROPOSABLE_TYPES } from './domain/lifecycle';
import { resolveMovement } from './apply';

/** The HR stage every default route has. */
export const HR_STAGE: StageDefinition = {
  key: 'hr',
  label: 'huvela.people.movements_engine.stages.hr',
  approvers: [{ kind: 'profile_holders', profile: 'hr_generalist', dataClass: 'employment' }],
  quorum: { kind: 'any' },
  due: { amount: 5, unit: 'business_days' },
  reminders: [3],
};

export const DEFAULT_ROUTE: RouteDefinition = {
  stages: [HR_STAGE],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
  expiry: { amount: 60, unit: 'calendar_days' },
};

/** The facts every Movement's case carries. */
export const MOVEMENT_FACTS = {
  movementType: 'code',
  reasonClass: 'code',
  legalEntity: 'legal_entity',
  effectiveDate: 'date',
  retroactive: 'boolean',
  factGroups: 'text',
  /** The unit the relationship is assigned to once the Movement holds: a transfer's receiving unit. */
  destinationUnit: 'unit',
} as const;

/**
 * The facts a termination's case carries besides those (item 6), for route conditions: its
 * Modality, who started it and the strongest outcome of the Dismissal Assessment (`unknown` without
 * a current one). Exported by `people.termination`.
 */
export const TERMINATION_FACTS = {
  modality: 'code',
  initiator: 'code',
  protection: 'code',
} as const;

const link = (subject: { id: string }) => `/huvela/people/movements/${subject.id}`;
const onResolved = (ctx: CommandContext, resolution: Resolution) => resolveMovement(ctx, resolution);

const presentFacts: NonNullable<RequestType['presentFacts']> = async (ctx, facts) => {
  const entity = Id.schema.safeParse(facts.legalEntity);
  const unit = Id.schema.safeParse(facts.destinationUnit);
  const on = LocalDate.schema.safeParse(facts.effectiveDate);
  const groups = new Map(registeredFactGroups().map(group => [group.id, group.labelKey]));
  return {
    legalEntity: entity.success ? await getLegalEntity(ctx, { id: entity.data }).then(row => row.displayName, () => null) : null,
    destinationUnit: unit.success ? await getUnit(ctx, { id: unit.data, on: on.data }).then(row => row.node?.name ?? null, () => null) : null,
    factGroups: typeof facts.factGroups === 'string' ? facts.factGroups.split(',').flatMap(code => groups.get(code) ?? []) : [],
    movementType: typeof facts.movementType === 'string' ? `huvela.people.movements_engine.types.${facts.movementType}` : null,
    reasonClass: typeof facts.reasonClass === 'string' ? `huvela.people.relationships_core.reasons.${facts.reasonClass}` : null,
  };
};

/** One Request Type per proposable Movement type: `people.hire`, `people.job_change`, … */
export const movementRequestTypes: readonly RequestType[] = PROPOSABLE_TYPES.map(type => defineRequestType({
  key: `people.${type}`,
  labelKey: `huvela.people.movements_engine.request_types.${type}`,
  subjectKind: movementKind,
  facts: MOVEMENT_FACTS,
  presentFacts,
  defaultRoute: DEFAULT_ROUTE,
  link,
  onResolved,
}));

/** A Correction Movement, whatever the type it corrects. */
export const correctionRequestType = defineRequestType({
  key: CORRECTION_REQUEST,
  labelKey: 'huvela.people.movements_engine.request_types.correction',
  subjectKind: movementKind,
  facts: MOVEMENT_FACTS,
  presentFacts,
  defaultRoute: DEFAULT_ROUTE,
  link,
  onResolved,
});

/**
 * The shipped optional variants (published retired, so an administrator switches one on by
 * publishing a new version of it): for a job change, a transfer and a reporting change, the line
 * manager at level 2, then HR; for a transfer, the receiving Unit Head (of the destination unit,
 * on the effective date) in parallel with the level-2 manager.
 */
export interface ShippedVariant {
  readonly requestType: string;
  readonly key: string;
  readonly nameKey: string;
  readonly definition: RouteDefinition;
}

const managerStage = (approvers: StageDefinition['approvers']): StageDefinition => ({
  key: 'manager',
  label: 'huvela.people.movements_engine.stages.manager',
  approvers,
  quorum: { kind: 'all' },
  due: { amount: 3, unit: 'business_days' },
});

/** The receiving Unit Head of a transfer: the head of the destination unit on the effective date. */
const RECEIVING_HEAD = { kind: 'unit_head', unitFact: 'destinationUnit', onFact: 'effectiveDate' } as const;

export const SHIPPED_VARIANTS: readonly ShippedVariant[] = [
  {
    requestType: 'people.job_change',
    key: 'manager_then_hr',
    nameKey: 'manager_then_hr',
    definition: { ...DEFAULT_ROUTE, stages: [managerStage([{ kind: 'line_manager', level: 2 }]), HR_STAGE] },
  },
  {
    requestType: 'people.reporting_change',
    key: 'manager_then_hr',
    nameKey: 'manager_then_hr',
    definition: { ...DEFAULT_ROUTE, stages: [managerStage([{ kind: 'line_manager', level: 2 }]), HR_STAGE] },
  },
  {
    requestType: 'people.transfer',
    key: 'manager_and_head_then_hr',
    nameKey: 'manager_and_head_then_hr',
    definition: { ...DEFAULT_ROUTE, stages: [managerStage([{ kind: 'line_manager', level: 2 }, RECEIVING_HEAD]), HR_STAGE] },
  },
];
