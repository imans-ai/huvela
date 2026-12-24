import { movementApplied, movementCancelled, relationshipCancelled, relationshipConfirmed } from '../../areas/people';
import { registerRecordTabRule } from '../../areas/people/ports';
import { openExposureReview, retireExposureReview, safetyCatalogs, safetyRecordKind } from '../../areas/safety';
import { registerCapability } from '../../kernel/access';
import { registerCatalogKind } from '../../kernel/catalog';
import { registerPortImplementation } from '../../kernel/country';
import { subjectKinds } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { brSafetyExposure } from '../../packs/br/safety';
import { genericSafetyExposure } from '../../packs/generic/safety';

export function register(): void {
  subjectKinds.register(safetyRecordKind, 'safety');
  registerCatalogKind(...safetyCatalogs);
  registerPortImplementation(brSafetyExposure, genericSafetyExposure);
  registerCapability('huvela.safety.view', { owner: 'safety', self: 'none', manager: 'none' });
  registerCapability('huvela.safety.exposure_manage', { owner: 'safety', self: 'none', manager: 'none', needs: { read: 'huvela.safety.view' } });
  registerCapability('huvela.safety.hazard_pay_view', { owner: 'safety', self: 'none', manager: 'none' });
  registerRecordTabRule({ id: 'safety.exposure', visible: (_ctx, viewer) => !viewer.self && viewer.can('huvela.safety.view') });
  subscribe(relationshipConfirmed, { name: 'safety.reviewHire', handle: (ctx, { data }) => openExposureReview(ctx, { ...data, trigger: 'hire', triggerId: data.relationshipId, date: data.startDate }) });
  subscribe(relationshipCancelled, { name: 'safety.cancelHireReview', handle: (ctx, { data }) => retireExposureReview(ctx, { ...data, triggerId: data.relationshipId, state: 'cancelled' }) });
  subscribe(movementApplied, { name: 'safety.reviewMovement', async handle(ctx, { data }) {
    if (data.type === 'hire' || !data.factGroups.some(group => ['work_setting', 'assignment'].includes(group))) return;
    await openExposureReview(ctx, { ...data, trigger: 'movement', triggerId: data.movementId, date: data.effectiveDate, corrects: data.correctsMovementId });
  } });
  subscribe(movementCancelled, { name: 'safety.cancelMovementReview', handle: (ctx, { data }) => retireExposureReview(ctx, { ...data, triggerId: data.movementId, state: 'cancelled' }) });
}
