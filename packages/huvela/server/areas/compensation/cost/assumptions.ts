import { recordAuditEvent } from '../../../kernel/audit';
import { covers } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { Money } from '../../../kernel/quantities';
import { getLegalEntity, listLegalEntities } from '../../../kernel/structure';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { defineTimeline } from '../../../kernel/timeline';
import { CONFIGURE, invalid, requireScope } from './access';
import type { LoadingAssumption } from './ports';
import { compensationLoadingAssumption } from './schema';

export const assumptionKind = defineSubjectKind('compensation_loading_assumption');
export const assumptionTimeline = defineTimeline({
  name: 'compensation.loading_assumption',
  subject: assumptionKind,
  table: compensationLoadingAssumption,
  anchors: (_ctx, id) => Promise.resolve({ legalEntityId: id }),
});

export const decimal = /^\d{1,15}(\.\d{1,6})?$/;

export const loadingSettings = defineQuery('compensation.loadingSettings', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(CONFIGURE)) throw new HuvelaError('no_permission', { params: { permission: CONFIGURE } });
  const rows = [];
  for (const entity of await listLegalEntities(ctx, {})) {
    if (!await covers(ctx, { capability: CONFIGURE, classes: [], scope: { legalEntityIds: [entity.id], unitIds: null } })) continue;
    const reading = await assumptionTimeline.at(ctx, { subjectId: entity.id, date: today(ctx.clock, entity.timeZone ?? TimeZone.utc) });
    rows.push({ id: entity.id, name: entity.displayName, currency: entity.currency, assumption: reading.state === 'known' ? { ...reading.value, from: reading.from } : null });
  }
  return rows;
});

export const saveLoadingAssumption = defineCommand('compensation.saveLoadingAssumption', async (ctx, input: LoadingAssumption & { legalEntityId: Id; from: LocalDate; reason?: string }) => {
  await requireScope(ctx, CONFIGURE, [], input.legalEntityId);
  await getLegalEntity(ctx, { id: input.legalEntityId });
  const { currency, rate, fixedMonthly, paymentsPerYear } = input;
  const name = input.name.trim();
  if (!name || name.length > 160) invalid('name');
  if (!decimal.test(rate)) invalid('rate');
  if (!decimal.test(fixedMonthly)) invalid('fixedMonthly');
  Money.parse(fixedMonthly, currency);
  if (!Number.isInteger(paymentsPerYear) || paymentsPerYear < 12 || paymentsPerYear > 24) invalid('paymentsPerYear');
  const from = LocalDate.parse(input.from);
  const current = await assumptionTimeline.at(ctx, { subjectId: input.legalEntityId, date: from });
  const value = { name, currency, rate, fixedMonthly, paymentsPerYear };
  if (current.state === 'known' && current.from === from) {
    const reason = input.reason?.trim();
    if (!reason) invalid('reason');
    await assumptionTimeline.correct(ctx, { subjectId: input.legalEntityId, from, value, reason });
  }
  else {
    await assumptionTimeline.change(ctx, { subjectId: input.legalEntityId, from, value });
  }
  await recordAuditEvent(ctx, { action: 'compensation.cost.assumption_saved', subject: { kind: assumptionKind, id: input.legalEntityId, legalEntityId: input.legalEntityId } });
  return { legalEntityId: input.legalEntityId, from, ...value };
});
