/**
 * Who approves a Reorganization ("Default Approval Routes": "the approver named in settings, else
 * HR").
 *
 * - `movements-reorganizations.approver`: a key of the `people` area's settings store (changed
 *   through `changePeopleSetting`, under `huvela.people.configure`), naming the Person who approves
 *   Reorganizations, or nobody (HR then approves).
 * - `ensureApproverRoute`: when a plan is submitted, the Reorganization Request Type's route variant
 *   `named-approver` is brought in step with the setting (a new version naming the Person, or a
 *   retired one when nobody is named), so the approvals module routes the case and the variant's
 *   history shows every change. The default route in code is HR.
 */
import { z } from 'zod';
import { listRoutes, publishRouteVariant } from '../../../../kernel/approvals';
import type { CommandContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { definePeopleSetting } from '../../identity/persons/ports';
import { settingValue } from '../../identity/persons/settings';
import { REORGANIZATION_REQUEST_TYPE } from './kinds';

export const reorganizationApproverSetting = definePeopleSetting<string | null>({
  id: 'movements-reorganizations.approver',
  labelKey: 'huvela.people.movements_reorganizations.settings.approver',
  schema: z.string().uuid().nullable(),
  defaultValue: null,
});

export const APPROVER_VARIANT = 'named-approver';

/** Publishes the route variant that names the setting's approver, when it is not the one in force. */
export async function ensureApproverRoute(ctx: CommandContext): Promise<void> {
  const personId = (await settingValue(ctx, reorganizationApproverSetting)) as Id | null;
  const routes = (await listRoutes(ctx, {})).find(route => route.key === REORGANIZATION_REQUEST_TYPE);
  const variant = routes?.variants.find(item => item.variant === APPROVER_VARIANT);
  const latest = variant?.versions[0];
  const named = latest && !latest.retired ? latest.definition.stages[0]?.approvers[0] : undefined;
  const current = named && named.kind === 'person' ? named.personId : null;
  if (current === personId) return;
  if (personId === null && !variant) return;
  await publishRouteVariant(ctx, {
    requestType: REORGANIZATION_REQUEST_TYPE,
    ...(variant ? { variant: APPROVER_VARIANT } : { key: APPROVER_VARIANT }),
    name: 'Reorganization approver',
    priority: 10,
    definition: {
      stages: [{
        key: 'approver',
        label: 'huvela.people.movements_reorganizations.stages.approver',
        approvers: [personId ? { kind: 'person', personId } : { kind: 'profile_holders', profile: 'hr_generalist' }],
        quorum: { kind: 'any' },
      }],
      fallback: { kind: 'profile_holders', profile: 'administrator' },
    },
    retired: personId === null,
    note: 'Kept in step with the Reorganization approver of People settings.',
  }, { expectedVersion: variant?.version ?? 0 });
}
