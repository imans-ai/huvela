/**
 * The group's Request Types (ADR 0007), registered from its composition file. The area keeps its
 * Movements and their states; the approvals module only says who decides and what they decided, and
 * calls the effect in the deciding transaction.
 *
 * - `people.termination` and `people.reinstatement`: Movements like any other, so they take the
 *   engine's default route (one HR stage: holders of the HR generalist profile whose Grant covers
 *   the relationship and carries `employment`), its facts and its effect (`resolveMovement`: the
 *   stale check, Documents and Acceptances, then the apply).
 *   A termination also exports `modality`, `initiator` and `protection`, so a route variant can
 *   add a stage for a dismissal or a protected worker.
 * - `people.entity_transfer`: HR of the origin and HR of the destination, both seats of one stage
 *   (quorum all), each scoped by a `legal_entity` fact; its effect applies both halves.
 */
import { type RouteDefinition, defineRequestType } from '../../../../kernel/approvals';
import type { CommandContext } from '../../../../kernel/http';
import { resolveMovement } from '../../movements/engine/apply';
import { DEFAULT_ROUTE, HR_STAGE, MOVEMENT_FACTS, TERMINATION_FACTS } from '../../movements/engine/request-types';
import { movementKind } from '../core/kinds';
import { ENTITY_TRANSFER_REQUEST, REINSTATEMENT_REQUEST, TERMINATION_REQUEST } from './keys';
import { onTransferResolved } from './transfer';

const KEY = 'huvela.people.relationships_chains.request_types';

/** The Movement page, beside the decision panel. */
const link = (subject: { readonly id: string }) => `/huvela/people/movements/${subject.id}`;

export const terminationRequest = defineRequestType({
  key: TERMINATION_REQUEST,
  labelKey: `${KEY}.termination`,
  subjectKind: movementKind,
  facts: { ...MOVEMENT_FACTS, ...TERMINATION_FACTS },
  defaultRoute: DEFAULT_ROUTE,
  link,
  onResolved: (ctx: CommandContext, resolution) => resolveMovement(ctx, resolution),
});

export const reinstatementRequest = defineRequestType({
  key: REINSTATEMENT_REQUEST,
  labelKey: `${KEY}.reinstatement`,
  subjectKind: movementKind,
  facts: MOVEMENT_FACTS,
  defaultRoute: DEFAULT_ROUTE,
  link,
  onResolved: (ctx: CommandContext, resolution) => resolveMovement(ctx, resolution),
});

/** HR of the origin and HR of the destination, one stage, quorum all. */
const TRANSFER_ROUTE: RouteDefinition = {
  ...DEFAULT_ROUTE,
  stages: [{
    ...HR_STAGE,
    label: `${KEY}.stages.hr_both`,
    approvers: [
      { kind: 'profile_holders', profile: 'hr_generalist', dataClass: 'employment', scopeFact: 'originLegalEntity' },
      { kind: 'profile_holders', profile: 'hr_generalist', dataClass: 'employment', scopeFact: 'destinationLegalEntity' },
    ],
    quorum: { kind: 'all' },
  }],
};

export const entityTransferRequest = defineRequestType({
  key: ENTITY_TRANSFER_REQUEST,
  labelKey: `${KEY}.entity_transfer`,
  subjectKind: movementKind,
  facts: { originLegalEntity: 'legal_entity', destinationLegalEntity: 'legal_entity', effectiveDate: 'date' },
  defaultRoute: TRANSFER_ROUTE,
  link,
  onResolved: onTransferResolved,
});
