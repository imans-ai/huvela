import { createHash } from 'node:crypto';
import { and, eq, getTableColumns } from 'drizzle-orm';
import { authorize, linkedPersonOf, linkedUserOf, linkedUsersOf, profileHolders, readWithAccess } from '../../kernel/access';
import { recordAuditEvent } from '../../kernel/audit';
import { type Identified, type IdentifyInput, identify, requireDeviceCapability } from '../../kernel/devices';
import { acceptBundle, acceptanceBundleToShow, acceptanceStatus, acceptanceToShow, acceptanceToShowFor, BUNDLE_LIMIT, KIOSK_LEVELS, kioskBundleToShow, recordOnBehalfFor, withdrawAcceptanceFor, type OnBehalfRecord } from '../../kernel/documents';
import { HuvelaError } from '../../kernel/errors';
import { defineCommand, defineQuery, type Command, type CommandContext, type OperationContext } from '../../kernel/http';
import { type Id, newId } from '../../kernel/ids';
import { emit } from '../../kernel/notifications';
import { people, relationshipFacts } from '../../kernel/people-port';
import { getLegalEntity } from '../../kernel/structure';
import { LocalDate, today } from '../../kernel/time';
import { counterReminder, storeroom, workerReminder } from './notices';
import { issuanceSources, type Selection } from './ports';
import { issuanceLine as line, issuanceSitting as sitting } from './schema';

const PERFORM = 'huvela.issuance.perform';
const PENDING = 'huvela.issuance.pending_view';
const PAPER = 'huvela.issuance.confirm_on_behalf';
const SELF = 'huvela.self.use';
const TEAM = 'huvela.team.use';
export const CONFIRM_RECEIPT_CAPABILITY = 'issuance.confirm_receipt';
const kind = 'issuance';
type Sitting = typeof sitting.$inferSelect;
type Line = typeof line.$inferSelect;
type Scope = 'self' | 'team' | 'counter';
const subjects = { person: sitting.personId, relationship: sitting.relationshipId, legalEntity: sitting.legalEntityId };
const day = (ctx: OperationContext) => LocalDate.parse(ctx.clock.now().slice(0, 10));
const tenant = (ctx: OperationContext, table: typeof line | typeof sitting) => eq(table.organizationId, ctx.organization.id);

function refuse(code: ConstructorParameters<typeof HuvelaError>[0], reason: string): never {
  throw new HuvelaError(code, { params: { reason }, message: `issuance: ${reason}` });
}

function permission(ctx: OperationContext, capability: typeof PERFORM | typeof PENDING | typeof PAPER | typeof SELF | typeof TEAM) {
  if (!ctx.can(capability)) refuse('no_permission', capability);
}

async function subject(ctx: OperationContext, relationshipId: Id) {
  const [fact] = await relationshipFacts(ctx, { relationshipIds: [relationshipId], on: day(ctx) });
  if (!fact) return refuse('not_found', 'relationship');
  return fact;
}

async function canReach(ctx: OperationContext, fact: Awaited<ReturnType<typeof subject>>, directory = false) {
  try {
    await authorize(ctx, { capability: PERFORM, subject: { ...fact, unitId: fact.unitId === 'unknown' ? undefined : fact.unitId }, classes: directory ? ['employment', 'directory'] : ['employment'] });
    return true;
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'no_access') return false;
    throw error;
  }
}

export const workers = defineQuery('issuance.workers', async (ctx, input: { text: string }) => {
  permission(ctx, PERFORM);
  if (input.text.trim().length < 2) return [];
  const matches = await people(ctx).search(ctx, { text: input.text.trim(), on: day(ctx), limit: 30 });
  const result: { value: Id; label: string }[] = [];
  const seen = new Set<Id>();
  for (const match of matches) {
    const facts = await relationshipFacts(ctx, { personIds: [match.personId], on: day(ctx) });
    for (const fact of facts) {
      if (seen.has(fact.relationshipId) || !await canReach(ctx, fact, true)) continue;
      seen.add(fact.relationshipId);
      const entity = await getLegalEntity(ctx, { id: fact.legalEntityId });
      result.push({ value: fact.relationshipId, label: `${match.displayName} · ${entity.displayName}` });
    }
  }
  return result;
});

export const dueFor = defineQuery('issuance.dueFor', async (ctx, input: { relationshipId: Id }) => {
  permission(ctx, PERFORM);
  const fact = await subject(ctx, input.relationshipId);
  if (ctx.actor.kind !== 'machine' && !await canReach(ctx, fact)) return refuse('no_access', 'outside_counter_population');
  const asOf = today(ctx.clock, (await getLegalEntity(ctx, { id: fact.legalEntityId })).timeZone);
  const results = await Promise.all(issuanceSources().map(async source => ({ source: source.key, ...(await source.due(ctx, { ...input, asOf })) })));
  return { lines: results.flatMap(({ source, lines }) => lines.map(row => ({ ...row, source }))), elsewhere: results.reduce((n, row) => n + row.elsewhere, 0) };
});

function anchor(row: Sitting) {
  return { kind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId };
}

async function audit(ctx: CommandContext, action: string, row: Sitting, lines: readonly { id: Id }[] = []) {
  await recordAuditEvent(ctx, { action: `issuance.sitting.${action}`, subject: anchor(row), changes: [
    { table: sitting, id: row.id, fields: [{ column: sitting.version, to: row.version }] },
    ...lines.map(({ id }) => ({ table: line, id, fields: [{ column: line.id, to: id }] })),
  ] });
}

export const perform = defineCommand('issuance.perform', async (ctx, input: { relationshipId: Id; selections: readonly (Selection & { source: string })[]; place: string }) => {
  const place = input.place.trim();
  if (!place || place.length > 200 || input.selections.length === 0 || input.selections.length > BUNDLE_LIMIT) return refuse('invalid_input', 'sitting_details');
  const due = await dueFor(ctx, { relationshipId: input.relationshipId });
  const seen = new Set<string>();
  for (const selected of input.selections) {
    const key = JSON.stringify([selected.source, selected.key]);
    const offered = due.lines.find(row => row.source === selected.source && row.key === selected.key);
    if (!offered) return refuse('no_access', 'line_not_available_at_this_counter');
    if (seen.has(key) || !Number.isSafeInteger(selected.quantity) || selected.quantity < 1
      || (offered.options.length && !offered.options.some(option => option.id === selected.optionId))) return refuse('invalid_input', 'selection');
    seen.add(key);
  }
  const fact = await subject(ctx, input.relationshipId);
  const date = today(ctx.clock, (await getLegalEntity(ctx, { id: fact.legalEntityId })).timeZone);
  const issuanceId = newId();
  const [row] = await ctx.tx.insert(sitting).values({ id: issuanceId, organizationId: ctx.organization.id, relationshipId: fact.relationshipId, personId: fact.personId, legalEntityId: fact.legalEntityId, performedAt: ctx.clock.now(), performedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId, place, version: 1 }).returning();
  if (!row) throw new Error('Issuance insert returned no row');
  const written = [];
  for (const source of issuanceSources()) {
    const selections = input.selections.filter(pick => pick.source === source.key);
    if (!selections.length) continue;
    const committed = await source.commit(ctx, { issuanceId, relationshipId: row.relationshipId, asOf: date, place, selections });
    if (committed.length !== selections.length) return refuse('domain_rule_violated', 'owner_did_not_write_every_line');
    written.push(...committed.map(item => ({ ...item, quantity: item.quantity ?? 1, id: newId(), issuanceId, organizationId: row.organizationId, source: source.key })));
  }
  const lines = await ctx.tx.insert(line).values(written).returning();
  await audit(ctx, 'performed', row, lines);
  return { id: row.id, version: row.version, count: lines.length };
});

async function ownPerson(ctx: OperationContext) {
  permission(ctx, SELF);
  const id = await linkedPersonOf(ctx);
  if (!id) return refuse('no_access', 'worker_login_required');
  return id;
}

async function envelope(ctx: OperationContext, id: Id, lock: boolean) {
  const query = ctx.tx.select().from(sitting).where(and(tenant(ctx, sitting), eq(sitting.id, id)));
  const [row] = await (lock ? query.for('update') : query);
  if (!row) return refuse('not_found', 'issuance');
  return row;
}

async function visible(ctx: OperationContext, capability: typeof SELF | typeof TEAM | typeof PENDING, filter?: Id) {
  return readWithAccess(ctx, {
    capability, subjectKind: kind, selfOnly: capability === SELF, subject: subjects, tables: sitting, logAllClasses: true,
    fields: { directoryPersonId: ['directory'] },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(sitting), directoryPersonId: sitting.personId, ...select }).from(sitting)
      .where(and(tenant(ctx, sitting), where, filter ? eq(sitting.relationshipId, filter) : undefined)).orderBy(sitting.performedAt, sitting.id),
  });
}

async function linesFor(ctx: OperationContext, row: Pick<Sitting, 'id' | 'relationshipId' | 'legalEntityId'>, scope: Scope) {
  const rows = await ctx.tx.select().from(line).where(and(tenant(ctx, line), eq(line.issuanceId, row.id))).orderBy(line.createdAt, line.id);
  const asOf = today(ctx.clock, (await getLegalEntity(ctx, { id: row.legalEntityId })).timeZone);
  const facts = new Map<string, { withdrawn?: boolean; disputed?: boolean }>();
  for (const source of issuanceSources()) {
    const ownerRefs = rows.filter(r => r.source === source.key).map(r => r.ownerRef);
    if (!ownerRefs.length) continue;
    for (const record of await source.pending(ctx, { scope, relationshipId: row.relationshipId, asOf, ownerRefs })) facts.set(`${source.key}:${record.ownerRef}`, record);
  }
  return Promise.all(rows.map(async (r) => {
    const owner = facts.get(`${r.source}:${r.ownerRef}`);
    const acceptance = r.acceptanceId ? await acceptanceStatus(ctx, { requestId: r.acceptanceId }) : null;
    const state = owner?.withdrawn
      ? 'withdrawn'
      : r.disposition === 'disputed' || owner?.disputed
        ? 'disputed'
        : acceptance?.state === 'withdrawn' || acceptance?.state === 'superseded'
          ? 'withdrawn'
          : !acceptance || acceptance.state === 'accepted' ? 'confirmed' : 'awaiting';
    return { ...r, state, acceptanceState: acceptance?.state ?? null } as const;
  }));
}

type LiveLine = Awaited<ReturnType<typeof linesFor>>[number];

function view(row: Pick<Sitting, 'id' | 'relationshipId' | 'version' | 'performedAt' | 'place'>, lines: readonly LiveLine[]) {
  const current = lines.filter(r => r.state !== 'withdrawn');
  const state = current.length === 0
    ? 'withdrawn'
    : current.some(r => r.state === 'disputed')
      ? 'disputed'
      : current.every(r => r.state === 'confirmed') ? 'confirmed' : current.some(r => r.state === 'confirmed') ? 'partly_confirmed' : 'awaiting';
  return { id: row.id, relationshipId: row.relationshipId, version: row.version, performedAt: row.performedAt, place: row.place, state,
    lines: lines.map(r => ({ id: r.id, label: r.label, kind: r.kind, size: r.size, quantity: r.quantity, state: r.state, acceptanceId: r.acceptanceId, outcome: r.disposition === 'refused' || r.disposition === 'unable' ? r.disposition : null, acceptanceState: r.acceptanceState })) };
}

export const received = defineQuery('issuance.received', async (ctx, input: { relationshipId?: Id } = {}) => {
  const personId = await ownPerson(ctx);
  if (input.relationshipId && (await people(ctx).employment(ctx, { relationshipId: input.relationshipId }))?.personId !== personId) return refuse('not_found', 'relationship');
  const sittings = (await visible(ctx, SELF, input.relationshipId)).filter(r => r.relationshipId && r.performedAt && r.place);
  const ids = input.relationshipId
    ? [input.relationshipId]
    : [...new Set([
        ...(await people(ctx).relationshipsOf(ctx, { personId, on: day(ctx) })).map(r => r.relationshipId), ...sittings.flatMap(r => r.relationshipId ? [r.relationshipId] : []),
      ])];
  const grouped = await Promise.all(sittings.flatMap(({ id, performedAt, place, relationshipId, legalEntityId, version }) => performedAt && place && relationshipId && legalEntityId && version
    ? [linesFor(ctx, { id, relationshipId, legalEntityId }, 'self').then(lines => ({ lines, view: view({ id, performedAt, place, relationshipId, version }, lines) }))]
    : []));
  const linked = new Set(grouped.flatMap(({ lines }) => lines.map(r => `${r.source}:${r.ownerRef}`)));
  const direct = await Promise.all(ids.flatMap(relationshipId => issuanceSources().map(async source =>
    (await source.holdings(ctx, { relationshipId, asOf: day(ctx) })).filter(r => !linked.has(`${source.key}:${r.ownerRef}`)).map(r => ({ ...r, source: source.key, relationshipId })))));
  return { sittings: grouped.map(g => g.view), direct: direct.flat() };
});

interface Dispute { lineId: Id; account: string }

async function work(ctx: OperationContext, input: { issuanceIds: readonly Id[]; disputedLines?: readonly { lineId: Id }[] }, lock: boolean) {
  const personId = await ownPerson(ctx);
  const ids = [...new Set(input.issuanceIds)].sort();
  if (!ids.length || ids.length !== input.issuanceIds.length || ids.length > BUNDLE_LIMIT) return refuse('invalid_input', 'issuance_ids');
  const rows = [];
  for (const id of ids) {
    const row = await envelope(ctx, id, lock);
    if (row.personId !== personId) return refuse('not_found', 'issuance');
    await authorize(ctx, { capability: SELF, selfOnly: true, subject: row, classes: ['employment'] });
    rows.push(row);
  }
  const lines = (await Promise.all(rows.map(row => linesFor(ctx, row, 'self')))).flat();
  const excluded = new Set((input.disputedLines ?? []).map(r => r.lineId));
  for (const id of excluded) if (!lines.some(r => r.id === id && r.state === 'awaiting' && r.acceptanceState === 'pending')) return refuse('version_conflict', 'line_no_longer_pending');
  return { rows, lines, ids: acceptanceIds(lines, excluded) };
}

function acceptanceIds(lines: readonly LiveLine[], excluded = new Set<Id>()) {
  const blocked = new Set(lines.filter(r => r.state === 'disputed' || excluded.has(r.id)).map(r => r.acceptanceId));
  return [...new Set(lines.flatMap(r => r.state === 'awaiting' && r.acceptanceState === 'pending' && r.acceptanceId && !blocked.has(r.acceptanceId) ? [r.acceptanceId] : []))];
}

export const ceremony = defineQuery('issuance.ceremony', async (ctx, input: { issuanceIds: readonly Id[]; disputedLines?: readonly { lineId: Id }[]; locale?: string }) => {
  const { ids, lines } = await work(ctx, input, false);
  const bundle = ids.length ? await acceptanceBundleToShow(ctx, { acceptanceIds: ids, locale: input.locale }) : null;
  const shown = new Map(bundle?.items.map(item => [item.request.id, item]));
  const pendingIds = [...new Set(lines.flatMap(r => r.acceptanceId && r.acceptanceState === 'pending' ? [r.acceptanceId] : []))];
  for (const id of pendingIds) if (!shown.has(id)) shown.set(id, await acceptanceToShow(ctx, { requestId: id, locale: input.locale }));
  return { hash: bundle?.hash ?? null, locale: bundle?.locale ?? input.locale, items: [...shown.values()], acceptedIds: ids };
});

async function recordDecision(ctx: CommandContext, rows: readonly Sitting[], lines: readonly LiveLine[], dispositions: ReadonlyMap<Id, NonNullable<Line['disposition']>>, action: string) {
  for (const r of lines) {
    const disposition = dispositions.get(r.id);
    if (disposition) await ctx.tx.update(line).set({ disposition }).where(and(tenant(ctx, line), eq(line.id, r.id)));
  }
  for (const row of rows) {
    const changed = lines.filter(r => r.issuanceId === row.id && dispositions.has(r.id));
    if (!changed.length) continue;
    const version = row.version + 1;
    await ctx.tx.update(sitting).set({ version }).where(and(tenant(ctx, sitting), eq(sitting.id, row.id)));
    await audit(ctx, action, { ...row, version }, changed);
  }
}

export const confirm = defineCommand('issuance.confirm', async (ctx, input: { issuanceIds: readonly Id[]; disputedLines?: readonly Dispute[]; hash?: string | null; locale?: string; confirmed: boolean }) => {
  if (!input.confirmed) return refuse('invalid_input', 'confirmation_required');
  const disputes = checkedDisputes(input.disputedLines);
  const { ids, lines, rows } = await work(ctx, input, true);
  return settle(ctx, { ids, lines, rows }, disputes, 'confirmed', () => acceptBundle(ctx, { acceptanceIds: ids, ceremony: { means: 'in_app', hash: input.hash ?? '', locale: input.locale, confirmed: input.confirmed } }));
});

function checkedDisputes(disputes: readonly Dispute[] = []) {
  if (new Set(disputes.map(r => r.lineId)).size !== disputes.length || disputes.some(r => !r.account.trim() || r.account.length > 2000)) return refuse('invalid_input', 'dispute_account');
  return disputes;
}

async function settle(ctx: CommandContext, { ids, lines, rows }: Awaited<ReturnType<typeof work>>, disputes: readonly Dispute[], action: string, accept: () => Promise<{ bundleId: Id }>, worker?: Identified) {
  if (!ids.length && !disputes.length) return refuse('version_conflict', 'nothing_to_confirm');
  const changes = new Map<Id, NonNullable<Line['disposition']>>();
  const withdrawn = new Set<Id>();
  for (const dispute of disputes) {
    const target = lines.find(r => r.id === dispute.lineId);
    const source = issuanceSources().find(s => s.key === target?.source);
    if (!target || !source) return refuse('domain_rule_violated', 'owner_unavailable');
    await source.dispute(ctx, { ownerRef: target.ownerRef, account: dispute.account.trim(), ...(worker ? { worker } : {}) });
    if (target.acceptanceId && !withdrawn.has(target.acceptanceId)) {
      await withdrawAcceptanceFor(ctx, { requestId: target.acceptanceId, reason: 'issuance.line_disputed' });
      withdrawn.add(target.acceptanceId);
    }
    changes.set(target.id, 'disputed');
  }
  const bundle = ids.length ? await accept() : null;
  for (const r of lines) if (r.state === 'awaiting' && r.acceptanceId && ids.includes(r.acceptanceId)) changes.set(r.id, 'self');
  await recordDecision(ctx, rows, lines, changes, action);
  return { bundleId: bundle?.bundleId ?? null, confirmed: lines.filter(r => changes.get(r.id) === 'self').length, disputed: disputes.length };
}

interface KioskInput extends IdentifyInput { locale?: string }
interface KioskDecision extends KioskInput { issuanceId: Id; hash: string }

function privateCommand<I, O>(command: Command<I, O>): Command<I, O> {
  const run: Command<I, O> = Object.assign((...args: Parameters<Command<I, O>>) => {
    if (args[2]?.idempotencyKey !== undefined || args[2]?.expectedVersion !== undefined) {
      return Promise.reject(new HuvelaError('invalid_input', { i18nKey: 'huvela.devices.errors.no_replay', message: 'Kiosk commands take only the displayed receipt hash' }));
    }
    return command(...args);
  }, { operation: command.operation, kind: 'command' as const });
  return Object.freeze(run);
}

async function kioskWorker(ctx: CommandContext, input: IdentifyInput) {
  await requireDeviceCapability(ctx, CONFIRM_RECEIPT_CAPABILITY);
  return identify(ctx, { code: input.code, pin: input.pin });
}

async function kioskDisplay(ctx: OperationContext, row: Sitting, lines: readonly LiveLine[], worker: Identified, locale?: string) {
  const display = view(row, lines);
  const ids = [...new Set(lines.flatMap(r => r.acceptanceState === 'pending' && r.acceptanceId ? [r.acceptanceId] : []))];
  const bundle = ids.length ? await kioskBundleToShow(ctx, { worker, acceptanceIds: ids, locale }) : null;
  const active = new Set(acceptanceIds(lines));
  // Bind the full view, including lines the worker may later exclude. Documents hashes the accepted subset.
  const hash = createHash('sha256').update(JSON.stringify([display, bundle?.hash])).digest('hex');
  const items = bundle?.items ?? [];
  return { shown: { ...display, hash, locale: bundle?.locale, items, canConfirm: items.every(item => !active.has(item.request.id) || KIOSK_LEVELS.includes(item.request.level)) }, bundle };
}

/** List only open sittings of the relationship identified at the kiosk. */
export const kioskIssuances = privateCommand(defineCommand('issuance.kioskIssuances', async (ctx, input: KioskInput) => {
  const worker = await kioskWorker(ctx, input);
  if (worker.outcome === 'refused') return worker;
  const rows = await ctx.tx.select().from(sitting).where(and(tenant(ctx, sitting), eq(sitting.personId, worker.personId), eq(sitting.relationshipId, worker.relationshipId))).orderBy(sitting.performedAt, sitting.id);
  const sittings = [];
  for (const row of rows) {
    const lines = await linesFor(ctx, row, 'self');
    if (!acceptanceIds(lines).length) continue;
    sittings.push((await kioskDisplay(ctx, row, lines, worker, input.locale)).shown);
  }
  return { outcome: 'identified' as const, sittings };
}));

async function kioskDecide(ctx: CommandContext, input: KioskDecision, disputes: readonly Dispute[], confirmRemaining: boolean) {
  const worker = await kioskWorker(ctx, input);
  if (worker.outcome === 'refused') return worker;
  const row = await envelope(ctx, input.issuanceId, true);
  if (row.personId !== worker.personId || row.relationshipId !== worker.relationshipId) return refuse('not_found', 'issuance');
  const lines = await linesFor(ctx, row, 'self');
  const { shown, bundle } = await kioskDisplay(ctx, row, lines, worker, input.locale);
  if (shown.hash !== input.hash) return refuse('version_conflict', 'receipt_changed');
  for (const { lineId } of disputes) {
    if (!lines.some(r => r.id === lineId && r.state === 'awaiting' && r.acceptanceState === 'pending')) return refuse('version_conflict', 'line_no_longer_pending');
  }
  const ids = confirmRemaining ? acceptanceIds(lines, new Set(disputes.map(r => r.lineId))) : [];
  const result = await settle(ctx, { lines, rows: [row], ids }, disputes, confirmRemaining ? 'confirmed_at_kiosk' : 'disputed_at_kiosk', () =>
    acceptBundle(ctx, { acceptanceIds: ids, ceremony: { means: 'kiosk_pin', worker, hash: bundle?.hashFor(ids) ?? '', locale: bundle?.locale, confirmed: true } }), worker);
  return { outcome: 'confirmed' as const, ...result };
}

/** One PIN acknowledgement of the sitting's remaining terms. The evidentiary weight for the PPE card
 * still needs specialist validation (NR-6; ADR 0173). */
export const confirmIssuance = privateCommand(defineCommand('issuance.confirmIssuance', async (ctx, input: KioskDecision & { confirmed: boolean; disputedLines?: readonly Dispute[] }) => {
  if (!input.confirmed) return refuse('invalid_input', 'confirmation_required');
  return kioskDecide(ctx, input, checkedDisputes(input.disputedLines), true);
}));

/** Send one line back to its owner without acknowledging any other line. */
export const disputeLine = privateCommand(defineCommand('issuance.disputeLine', async (ctx, input: KioskDecision & Dispute) => {
  const result = await kioskDecide(ctx, input, checkedDisputes([input]), false);
  return result.outcome === 'refused' ? result : { outcome: 'disputed' as const, disputed: result.disputed };
}));

async function paperSubject(ctx: OperationContext, id: Id, lock: boolean) {
  permission(ctx, PAPER);
  const row = await envelope(ctx, id, lock);
  if (ctx.actor.kind !== 'machine') await authorize(ctx, { capability: PAPER, subject: row, classes: ['employment'] });
  return row;
}

export const printout = defineQuery('issuance.printout', async (ctx, input: { issuanceId: Id; locale?: string }) => {
  const row = await paperSubject(ctx, input.issuanceId, false);
  const lines = await linesFor(ctx, row, 'counter');
  const ids = [...new Set(lines.flatMap(r => r.acceptanceId ? [r.acceptanceId] : []))];
  const statements = await Promise.all(ids.map(requestId => acceptanceToShowFor(ctx, { requestId, personId: row.personId, relationshipId: row.relationshipId, locale: input.locale })));
  let workerName: string | null = null;
  try {
    if (ctx.actor.kind !== 'machine') await authorize(ctx, { capability: PAPER, subject: row, classes: ['directory'] });
    workerName = (await people(ctx).displayNames(ctx, { personIds: [row.personId], purpose: 'everyday' })).get(row.personId) ?? null;
  }
  catch (error) {
    if (!(error instanceof HuvelaError && error.code === 'no_access')) throw error;
  }
  return { ...view(row, lines), statements, workerName };
});

export const confirmOnBehalf = defineCommand('issuance.confirmOnBehalf', async (ctx, input: { issuanceId: Id } & OnBehalfRecord) => {
  const row = await paperSubject(ctx, input.issuanceId, true);
  ctx.expectVersion(row.version);
  const lines = await linesFor(ctx, row, 'counter');
  const ids = acceptanceIds(lines);
  if (!ids.length) return refuse('version_conflict', 'nothing_to_confirm');
  const requests = await recordOnBehalfFor(ctx, { ...input, acceptanceIds: ids });
  const changes = new Map(lines.flatMap(r => r.state === 'awaiting' && r.acceptanceId && ids.includes(r.acceptanceId) ? [[r.id, input.outcome === 'signed' ? 'on_behalf' as const : input.outcome] as const] : []));
  await recordDecision(ctx, [row], lines, changes, 'recorded_on_behalf');
  return { requests, version: row.version + 1 };
});

function age(ctx: OperationContext, performedAt: string) {
  return Math.max(0, Math.floor((Date.parse(ctx.clock.now()) - Date.parse(performedAt)) / 86_400_000));
}

export const pending = defineQuery('issuance.pending', async (ctx, input: { scope: 'team' | 'counter'; olderThanDays?: number }) => {
  const rows = await visible(ctx, input.scope === 'team' ? TEAM : PENDING);
  const valid = rows.filter(r => r.personId && r.relationshipId && r.performedAt && (input.scope === 'counter' || r.allowedBy.rule === 'reporting_line'));
  const peopleIds = valid.flatMap(r => r.personId ? [r.personId] : []);
  const signIns = input.scope === 'counter' ? await linkedUsersOf(ctx, peopleIds) : new Map();
  const names = await people(ctx).displayNames(ctx, { personIds: valid.flatMap(r => r.directoryPersonId ? [r.directoryPersonId] : []), purpose: 'everyday' });
  return (await Promise.all(valid.map(async (row) => {
    if (!row.personId || !row.relationshipId || !row.performedAt || !row.legalEntityId || !row.version) return [];
    const lines = await linesFor(ctx, { id: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, input.scope);
    const awaiting = lines.filter(r => r.state === 'awaiting');
    const days = age(ctx, row.performedAt);
    const canRemind = acceptanceIds(lines).length > 0;
    const summary = { id: row.id, relationshipId: row.relationshipId, name: row.directoryPersonId ? names.get(row.directoryPersonId) ?? null : null, performedAt: row.performedAt, age: days, kinds: [...new Set(awaiting.map(r => r.kind))], awaiting: awaiting.length, canRemind };
    if (input.scope === 'team') return awaiting.length ? [summary] : [];
    const disputed = lines.filter(r => r.state === 'disputed').map(r => ({ id: r.id, label: r.label, source: r.source }));
    const awaitingLogin = awaiting.length > 0 && !signIns.has(row.personId);
    const overdue = awaiting.length > 0 && days >= (input.olderThanDays ?? 7);
    const outcome = lines.find(r => r.disposition === 'refused' || r.disposition === 'unable')?.disposition ?? null;
    return overdue || awaitingLogin || disputed.length || outcome ? [{ ...summary, version: row.version, disputed, awaitingLogin, overdue, outcome }] : [];
  }))).flat();
});

export const remind = defineCommand('issuance.remind', async (ctx, input: Id | { issuanceId: Id; scope?: 'team' | 'counter' }) => {
  const id = typeof input === 'string' ? input : input.issuanceId;
  const scope = typeof input === 'string' ? ctx.can(PENDING) ? 'counter' : 'team' : input.scope ?? 'team';
  const row = await envelope(ctx, id, true);
  const shown = (await visible(ctx, scope === 'team' ? TEAM : PENDING, row.relationshipId)).find(r => r.id === id && r.relationshipId && (scope === 'counter' || r.allowedBy.rule === 'reporting_line'));
  if (!shown) return refuse('not_found', 'issuance');
  if (!(await linesFor(ctx, row, scope)).some(r => r.state === 'awaiting' && r.acceptanceState === 'pending')) return refuse('version_conflict', 'nothing_to_remind');
  const login = await linkedUserOf(ctx, row.personId);
  const recipients = login ? [{ personId: row.personId }] : (await profileHolders(ctx, { profile: storeroom, subjects: [row], dataClass: 'employment' })).map(holder => ({ userId: holder.userId }));
  await emit(ctx, { type: login ? workerReminder : counterReminder, recipients, subject: anchor(row), key: `${row.id}:${day(ctx)}`, params: {} });
  await audit(ctx, 'reminded', row);
  return { routedTo: login ? 'worker' as const : 'counter' as const };
});
