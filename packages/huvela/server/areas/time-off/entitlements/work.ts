/**
 * The group's due work: `time-off.reconcile`, daily per Legal Entity, posts what the policies owe,
 * closes cycles (carry-over and expiry), expires lots and replays the regimes. Each run is a no-op
 * when nothing moved, and every figure it would post is also computed at read time (`balances`
 * shows a lot past its expiry as unusable even before the run).
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineWorkKind } from '../../../kernel/scheduler';

export const reconcileWork = defineWorkKind('time-off.reconcile', z.object({ legalEntityId: Id.schema }));
