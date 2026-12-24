/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: each field group's values are checked by the group, which names the field at fault.
 */
import { z } from 'zod';
import { listOf, listParams, periodParams } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { FIELD_GROUPS, POLICIES } from './domain/policy';
import { CHANGE_KINDS, REQUEST_STATES } from './domain/requests';

/** A file as the screens send it: its name and its bytes in base64 (5 MB at most once decoded). */
const file = z.object({
  name: z.string().trim().min(1).max(300),
  content: z.string().min(1).max(7_200_000),
});

const change = {
  group: z.enum(FIELD_GROUPS),
  values: z.record(z.string().max(40), z.unknown()),
  kind: z.enum(CHANGE_KINDS).optional(),
  effectiveDate: LocalDate.schema.nullish(),
  evidence: z.array(file).max(3).optional(),
  expectedRevision: z.string().min(1).max(400),
  note: z.string().max(1000).nullish(),
};

export const personQuery = z.object({ personId: Id.schema });
export const nothing = z.object({});
export const changeInput = z.object({ personId: Id.schema, ...change });
export const changeMineInput = z.object(change);

export const requestRef = z.object({ requestId: Id.schema });

export const decideInput = z.object({
  requestId: Id.schema,
  outcome: z.enum(['approved', 'rejected', 'returned']),
  comment: z.string().max(1000).nullish(),
  kind: z.enum(CHANGE_KINDS).nullish(),
});

export const resubmitInput = z.object({
  requestId: Id.schema,
  values: z.record(z.string().max(40), z.unknown()).nullish(),
  effectiveDate: LocalDate.schema.nullish(),
  evidence: z.array(file).max(3).optional(),
  note: z.string().max(1000).nullish(),
  expectedRevision: z.string().min(1).max(400),
});

export const queueQuery = z.object({
  ...listParams,
  ...periodParams,
  state: listOf(['open', ...REQUEST_STATES]),
  group: listOf(FIELD_GROUPS),
});

export const policyInput = z.object({ group: z.enum(FIELD_GROUPS), policy: z.enum(POLICIES).nullable() });
