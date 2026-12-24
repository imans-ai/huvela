import { and, desc, eq, getTableColumns, lte, ne } from 'drizzle-orm';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, commandSavepoint, defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { activeOnly } from '../../../kernel/privacy';
import { z } from 'zod';
import { personNames } from '../../people';
import { type ChoiceLine, priceChoices, refuseChoice } from './domain/choice';
import { type ChoiceOffer, benefitCatalogue, benefitEnrolment } from './ports';
import { MANAGE_CHOICES, OWN_CHOICES, choiceRules, electionKind, windowKind } from './programs';
import { benefitElection as e, choiceWindow as w } from './schema';
import { CHOICE_ACTIVITY, organization, subjectOf, versionOf, windowOf } from './windows';

type Election = typeof e.$inferSelect;
type Window = typeof w.$inferSelect;
const choiceHandedOver = defineEventType('compensation.election.handedOver.v1', z.object({ electionId: Id.schema }));
const retained = (ctx: OperationContext) => activeOnly(ctx, { activity: CHOICE_ACTIVITY, person: e.personId, legalEntity: e.legalEntityId });
const match = (ctx: OperationContext, id: Id) => and(eq(e.organizationId, organization(ctx)), eq(e.id, id), retained(ctx));
const auditSubject = (row: Election) => ({ kind: electionKind, id: row.id, ...subjectOf(row), employmentRelationshipId: row.relationshipId });
const editable = (row: Election) => row.details.state === 'invited' || row.details.state === 'draft';
const open = (ctx: OperationContext, window: Window) => window.opensAt <= ctx.clock.now() && ctx.clock.now() < window.closesAt;

async function getForUpdate(ctx: CommandContext, id: Id) {
  const [row] = await ctx.tx.select().from(e).where(match(ctx, id)).for('update');
  if (!row) refuseChoice('election_not_found', 'not_found');
  return row;
}

async function update(ctx: CommandContext, row: Election, details: Election['details'], action: string) {
  const [updated] = await ctx.tx.update(e).set({ details, version: row.version + 1 }).where(match(ctx, row.id)).returning();
  await recordAuditEvent(ctx, { action: `compensation.election.${action}`, subject: auditSubject(row), changes: [{ table: e, id: row.id, fields: [e.details, e.version] }] });
  return updated!;
}

async function workerElection(ctx: CommandContext, id: Id) {
  const row = await getForUpdate(ctx, id);
  await authorize(ctx, { capability: OWN_CHOICES, selfOnly: true, subject: subjectOf(row), classes: ['compensation'] });
  ctx.expectVersion(row.version);
  const window = await windowOf(ctx, row.windowId);
  if (!open(ctx, window)) refuseChoice('window_closed');
  if (!editable(row)) refuseChoice('election_final');
  return { row, window };
}

async function checkSelection(ctx: OperationContext, row: Election, window: Window, codes: readonly string[]) {
  const { version } = await versionOf(ctx, window.programVersionId);
  const lines = priceChoices(version.terms, codes, window.categories ?? undefined);
  const { rules, packRelease } = await choiceRules(ctx, row.legalEntityId, window.effectiveFrom);
  const warnings = rules.reviewElection(version.terms, lines);
  const catalogue = benefitCatalogue();
  if (lines.length && !catalogue) refuseChoice('catalogue_unavailable', 'unsupported');
  const offers = lines.length ? await catalogue!(ctx, { relationshipId: row.relationshipId, on: window.effectiveFrom }) : [];
  const selected = lines.map((line) => {
    const offer = offerOf(line, offers);
    if (!offer?.eligible) refuseChoice(offer?.reason ?? 'offer_unavailable');
    return offer;
  });
  return { lines, selected, packRelease, warnings };
}

function offerOf(line: ChoiceLine, offers: readonly ChoiceOffer[]) {
  return offers.find(offer => offer.planId === line.planId && offer.option === line.option && offer.category === line.category);
}

export const saveElection = defineCommand('compensation.saveElection', async (ctx, input: { electionId: Id; codes: string[] }) => {
  const { row, window } = await workerElection(ctx, input.electionId);
  const { lines, packRelease, warnings } = await checkSelection(ctx, row, window, input.codes);
  return { ...await update(ctx, row, { state: 'draft', lines, packRelease }, 'saved'), warnings };
});

function refusal(error: unknown) {
  if (!(error instanceof HuvelaError) || !['domain_rule_violated', 'version_conflict', 'not_found', 'no_access', 'unsupported'].includes(error.code)) throw error;
  const reason = error.details && typeof error.details === 'object' && 'rule' in error.details ? error.details.rule : undefined;
  return typeof reason === 'string' ? reason : error.code;
}

async function handOver(ctx: CommandContext, row: Election, window: Window, selection: Awaited<ReturnType<typeof checkSelection>>, defaulted: boolean) {
  const { lines, selected, packRelease, warnings } = selection;
  const details = { lines, packRelease, defaulted };
  const submit = benefitEnrolment();
  if (selected.length && !submit) return update(ctx, row, { ...details, state: 'action_required', reason: 'enrolment_unavailable' }, 'deferred');
  let answer: Awaited<ReturnType<NonNullable<typeof submit>>> = { state: 'enrolled', references: [] };
  try {
    if (selected.length) answer = await commandSavepoint(ctx, isolated => submit!(isolated, {
      relationshipId: row.relationshipId, on: window.effectiveFrom, offers: selected, key: row.id, defaulted,
    }));
  }
  catch (error) {
    return update(ctx, row, { ...details, state: 'rejected', reason: refusal(error) }, 'rejected');
  }
  await publish(ctx, choiceHandedOver, { subject: auditSubject(row), data: { electionId: row.id } });
  return { ...await update(ctx, row, { ...details, ...answer }, 'handed_over'), warnings };
}

export const submitElection = defineCommand('compensation.submitElection', async (ctx, input: { electionId: Id }) => {
  const { row, window } = await workerElection(ctx, input.electionId);
  if (row.details.state !== 'draft') refuseChoice('election_not_saved');
  return handOver(ctx, row, window, await checkSelection(ctx, row, window, row.details.lines.map(line => line.code)), false);
});

async function defaultRow(ctx: CommandContext, row: Election, window: Window) {
  const { version } = await versionOf(ctx, window.programVersionId);
  const prior = await ctx.tx.select({ details: e.details }).from(e).innerJoin(w, and(eq(e.organizationId, w.organizationId), eq(e.windowId, w.id)))
    .where(and(eq(e.organizationId, organization(ctx)), eq(e.relationshipId, row.relationshipId), eq(e.legalEntityId, row.legalEntityId),
      ne(w.id, window.id), lte(w.closesAt, window.opensAt), retained(ctx))).orderBy(desc(w.closesAt));
  const previous = prior.find(({ details }) => details.state === 'enrolled')?.details.lines;
  if (previous) {
    const codes = previous.filter(line => !window.categories || window.categories.includes(line.category)).map(line => line.code);
    let selection: Awaited<ReturnType<typeof checkSelection>> | undefined;
    try {
      selection = await checkSelection(ctx, row, window, codes);
    }
    catch (error) { refusal(error); }
    if (selection && previous.every(line => !codes.includes(line.code) || selection.lines.some(item => item.code === line.code && item.planId === line.planId && item.option === line.option))) {
      return handOver(ctx, row, window, selection, true);
    }
  }
  const codes = version.terms.defaults.filter(code => !window.categories || version.terms.menu.some(line => line.code === code && window.categories?.includes(line.category)));
  let selection;
  try {
    selection = await checkSelection(ctx, row, window, codes);
  }
  catch (error) {
    return update(ctx, row, { state: 'action_required', lines: [], defaulted: true, reason: refusal(error) }, 'default_unavailable');
  }
  return handOver(ctx, row, window, selection, true);
}

async function applyDefaults(ctx: CommandContext, window: Window, staff: boolean) {
  if (ctx.clock.now() < window.closesAt) refuseChoice('window_not_closed');
  if (staff) {
    const { legalEntityId } = await versionOf(ctx, window.programVersionId);
    await authorize(ctx, { capability: MANAGE_CHOICES, subject: { legalEntityId, personId: null }, classes: [] });
  }
  // Stable order prevents competing deadline workers from reversing the row lock order.
  const rows = await ctx.tx.select().from(e).where(and(eq(e.organizationId, organization(ctx)), eq(e.windowId, window.id), retained(ctx))).orderBy(e.id).for('update');
  const applied = [];
  for (const row of rows.filter(editable)) {
    if (staff) await authorize(ctx, { capability: MANAGE_CHOICES, subject: subjectOf(row), classes: ['compensation'] });
    applied.push(await defaultRow(ctx, row, window));
  }
  return applied;
}

export const applyDefaultElections = defineCommand('compensation.applyDefaultElections', async (ctx, input: { windowId: Id }) => {
  const window = await windowOf(ctx, input.windowId);
  const rows = await applyDefaults(ctx, window, true);
  await recordAuditEvent(ctx, { action: 'compensation.choice_window.defaulted', subject: { kind: windowKind, id: window.id } });
  return rows;
});

export async function onWindowDeadline(ctx: CommandContext, work: { payload: { windowId: Id } }): Promise<void> {
  const window = await windowOf(ctx, work.payload.windowId);
  if (ctx.clock.now() >= window.closesAt) await applyDefaults(ctx, window, false);
}

type Scope = { relationshipId?: Id; self?: boolean };
async function visibleElections(ctx: OperationContext, input: Scope) {
  return readWithAccess(ctx, {
    capability: input.self ? OWN_CHOICES : MANAGE_CHOICES, selfOnly: input.self === true, subjectKind: electionKind,
    subject: { person: e.personId, relationship: e.relationshipId, legalEntity: e.legalEntityId }, tables: e,
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(e), ...select }).from(e).where(and(eq(e.organizationId, organization(ctx)), where,
      input.relationshipId ? eq(e.relationshipId, input.relationshipId) : undefined, retained(ctx))).orderBy(desc(e.id)).limit(250),
  });
}

export const elections = defineQuery('compensation.elections', async (ctx, input: Scope) => {
  const rows = await visibleElections(ctx, input);
  const { names } = await personNames(ctx, { ids: rows.flatMap(row => row.personId ? [row.personId] : []), purpose: 'everyday' });
  return (await Promise.all(rows.map(async ({ id, details, version, relationshipId, personId, windowId }) => {
    if (details === undefined || windowId === undefined) return null;
    const window = await windowOf(ctx, windowId);
    return { ...window, id, details, version, relationshipId, windowId, personName: personId ? names[personId] ?? null : null };
  }))).filter(row => row !== null);
});

export const openWindows = defineQuery('compensation.openWindows', async (ctx, input: Scope) => {
  const result = [];
  for (const row of await visibleElections(ctx, input)) {
    if (!row.details || row.windowId === undefined || row.relationshipId === undefined) continue;
    const window = await windowOf(ctx, row.windowId);
    if (!open(ctx, window)) continue;
    const { version, name } = await versionOf(ctx, window.programVersionId);
    const offers = await benefitCatalogue()?.(ctx, { relationshipId: row.relationshipId, on: window.effectiveFrom }) ?? [];
    const options = version.terms.menu.filter(line => !window.categories || window.categories.includes(line.category)).map((line) => {
      const offer = offerOf(line, offers);
      return { code: line.code, name: offer?.name ?? null, price: line.price, wallet: line.wallet, locked: line.locked ?? false,
        eligible: offer?.eligible ?? false, reason: offer?.reason ?? (offer ? null : 'offer_unavailable') };
    });
    result.push({ ...window, name, unit: version.terms.unit, wallets: version.terms.wallets, options, electionId: row.id,
      relationshipId: row.relationshipId, version: row.version, details: row.details });
  }
  return result;
});
