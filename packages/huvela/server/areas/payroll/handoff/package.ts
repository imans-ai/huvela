/**
 * The Hand-off Package: the identity and content hash fixed at approval, rendered as Due Work into
 * one file per run revision, always a full snapshot with a section of changes since the previously
 * dispatched package. A revision is a new full package that names the hash of the one it
 * supersedes; a delta alone is never issued.
 *
 * The file is HTML: a human summary, the per-person tables (they open in a spreadsheet) and the
 * canonical JSON in a `<script type="application/json">` block with its `schemaVersion`. A workbook
 * format and processor-specific layouts (`payroll.defineHandoffFormat`) are later work. Left out:
 * protected data, contact data, dependants, documents that are not inputs, any other Legal Entity.
 *
 * Where it is kept: in the package row itself, classified
 * `payroll_financial`, with its SHA-256, never changed once rendered. Storing an issued Document
 * needs `huvela.documents.manage` for the class, which no payroll profile holds and which the
 * rendering Due Work, run by a machine actor, can never have. The file is read through
 * `packageFile`, which requires the reader to reach, under `huvela.payroll.exchange` with
 * `payroll_financial`, every relationship the package lists, and logs that read: the access log is
 * the evidence of who took it. An issued Document waits for a documents seam that lets an area
 * store one under its own capability.
 */
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { z } from 'zod';
import { readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineQuery } from '../../../kernel/http';
import { Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { getLegalEntity } from '../../../kernel/structure';
import { elementsForPayroll, nameIn } from '../../pay';
import { codesOn } from '../engagements/engagements';
import { type InputFactRow, type InputLineRow, type InputSetRow, setContent } from '../inputs/collect';
import { payrollInputFact, payrollInputSet } from '../inputs/schema';
import { canonicalJson } from '../runs/domain/lifecycle';
import { contentHash } from '../runs/hash';
import { type PackageChange, changesBetween, packageIdentity } from './domain/changes';
import { notFound, refuse } from '../runs/errors';
import { packageIssued } from '../runs/events';
import { payrollInputFactKind, payrollPackageKind, payrollRunKind } from '../runs/kinds';
import { type RunRow, findRun } from '../runs/store';
import { payrollDispatch, payrollPackage, payrollRefusal } from './schema';

export const PACKAGE_SCHEMA_VERSION = 1;

export const renderPackageWork = defineWorkKind('payroll.renderPackage', z.object({ packageId: Id.schema }));

type PackageRow = typeof payrollPackage.$inferSelect;

/** The last package of a run that was dispatched, the one a new package's changes are computed against. */
export async function lastDispatched(ctx: OperationContext, runId: Id): Promise<PackageRow | null> {
  const dispatched = await ctx.tx.selectDistinct({ packageId: payrollDispatch.packageId }).from(payrollDispatch)
    .where(and(eq(payrollDispatch.organizationId, ctx.organization.id), eq(payrollDispatch.runId, runId)));
  if (dispatched.length === 0) return null;
  const [row] = await ctx.tx.select().from(payrollPackage)
    .where(and(eq(payrollPackage.organizationId, ctx.organization.id), inArray(payrollPackage.id, dispatched.map(item => item.packageId))))
    .orderBy(desc(payrollPackage.revision))
    .limit(1);
  return row ?? null;
}

/**
 * Fixes the identity and content hash of a run revision's package (inside the approval effect) and
 * schedules its rendering. Dispatch is refused until it is rendered.
 */
export async function fixPackage(ctx: CommandContext, run: RunRow, set: InputSetRow): Promise<PackageRow> {
  const previous = await lastDispatched(ctx, run.id);
  const hash = contentHash(packageIdentity({ schemaVersion: PACKAGE_SCHEMA_VERSION, runId: run.id, revision: run.revision, setHash: set.contentHash, supersedes: previous?.contentHash ?? null }));
  const [created] = await ctx.tx.insert(payrollPackage).values({
    id: newId(),
    organizationId: ctx.organization.id,
    runId: run.id,
    revision: run.revision,
    inputSetId: set.id,
    legalEntityId: run.legalEntityId,
    schemaVersion: PACKAGE_SCHEMA_VERSION,
    contentHash: hash,
    supersedesId: previous?.id ?? null,
    supersedesHash: previous?.contentHash ?? null,
    state: 'rendering',
  }).returning();
  await schedule(ctx, renderPackageWork, { subject: { kind: payrollPackageKind, id: created!.id }, key: created!.id, due: ctx.clock.now(), payload: { packageId: created!.id } });
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_package.fixed',
    subject: { kind: payrollPackageKind, id: created!.id, legalEntityId: run.legalEntityId },
    changes: [{ table: payrollPackage, id: created!.id, fields: [payrollPackage.contentHash, payrollPackage.supersedesHash] }],
  });
  return created!;
}

// ---------------------------------------------------------------------------------------------
// Rendering

const escape = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[char]!);

interface Snapshot {
  readonly schemaVersion: number;
  readonly packageHash: string;
  readonly supersedes: string | null;
  readonly run: Readonly<Record<string, unknown>>;
  readonly people: readonly Readonly<Record<string, unknown>>[];
  readonly changes: readonly PackageChange[];
  readonly waivedFindings: readonly Readonly<Record<string, unknown>>[];
}

function html(snapshot: Snapshot, labels: { title: string; entity: string }): string {
  const rows = snapshot.people.map((person) => {
    const lines = (person.lines as Readonly<Record<string, unknown>>[]).map(line => `<tr><td>${escape(line.processorCode)}</td><td>${escape(line.element)}</td><td>${escape(line.quantity)}</td><td>${escape(line.unit)}</td><td>${escape(line.from)}</td><td>${escape(line.to)}</td><td>${escape(line.amount)}</td><td>${escape(line.reference)}</td><td>${escape(line.source)}</td></tr>`).join('');
    return `<section><h2>${escape(person.name)} · ${escape(person.registrationNumber)}</h2><p>${escape(person.category)} · ${escape(person.start)} – ${escape(person.end)}</p><table><thead><tr><th>Code</th><th>Element</th><th>Qty</th><th>Unit</th><th>From</th><th>To</th><th>Amount</th><th>Rate</th><th>Source</th></tr></thead><tbody>${lines}</tbody></table></section>`;
  }).join('');
  const changes = snapshot.changes.map(change => `<li>${escape(change.kind)}: ${escape(change.relationshipId)} ${escape(change.elements.join(', '))}</li>`).join('');
  const json = canonicalJson(snapshot).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escape(labels.title)}</title><style>body{font-family:sans-serif}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:2px 6px;font-size:12px}</style></head><body>`
    + `<h1>${escape(labels.title)}</h1><p>${escape(labels.entity)} · ${escape(snapshot.run.periodKey)} · ${escape(snapshot.run.runKind)} · rev ${escape(snapshot.run.revision)}</p>`
    + `<p>Package ${escape(snapshot.packageHash)}${snapshot.supersedes ? ` · supersedes ${escape(snapshot.supersedes)}` : ''} · schema ${snapshot.schemaVersion}</p>`
    + `<p>People: ${snapshot.people.length}. Huvela computes no tax, charge or net figure; amounts shown are inputs only.</p>`
    + `<h2>Changes since the last package</h2><ul>${changes || '<li>—</li>'}</ul>${rows}`
    + `<script type="application/json" id="huvela-package">${json}</script></body></html>`;
}

/** Renders a package into its file (the Due Work handler, registered from composition). Idempotent. */
export async function renderPackage(ctx: CommandContext, packageId: Id): Promise<void> {
  const [row] = await ctx.tx.select().from(payrollPackage)
    .where(and(eq(payrollPackage.organizationId, ctx.organization.id), eq(payrollPackage.id, packageId)))
    .limit(1);
  if (!row || row.state === 'ready') return;
  const run = await findRun(ctx, row.runId);
  const entity = await getLegalEntity(ctx, { id: run.legalEntityId });
  const { facts, lines } = await setContent(ctx, row.inputSetId);
  let before: readonly InputLineRow[] | null = null;
  if (row.supersedesId) {
    const [old] = await ctx.tx.select().from(payrollPackage).where(and(eq(payrollPackage.organizationId, ctx.organization.id), eq(payrollPackage.id, row.supersedesId))).limit(1);
    if (old) before = (await setContent(ctx, old.inputSetId)).lines;
  }
  const { elements } = await elementsForPayroll(ctx, { legalEntityId: run.legalEntityId, elementIds: lines.map(line => line.elementId), date: run.periodFrom });
  const codes = await codesOn(ctx, { engagementId: run.engagement.engagementId, date: run.periodFrom });
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(facts.map(fact => fact.personId))], purpose: 'everyday' });
  const byPerson = new Map<Id, { facts: InputFactRow[]; lines: InputLineRow[]; personId: Id }>();
  for (const fact of facts) byPerson.set(fact.relationshipId, { ...(byPerson.get(fact.relationshipId) ?? { facts: [], lines: [], personId: fact.personId }), facts: [...(byPerson.get(fact.relationshipId)?.facts ?? []), fact] });
  for (const line of lines) byPerson.set(line.relationshipId, { ...(byPerson.get(line.relationshipId) ?? { facts: [], lines: [], personId: line.personId }), lines: [...(byPerson.get(line.relationshipId)?.lines ?? []), line] });
  const [set] = await ctx.tx.select().from(payrollInputSet).where(and(eq(payrollInputSet.organizationId, ctx.organization.id), eq(payrollInputSet.id, row.inputSetId))).limit(1);
  const snapshot: Snapshot = {
    schemaVersion: PACKAGE_SCHEMA_VERSION,
    packageHash: row.contentHash,
    supersedes: row.supersedesHash,
    run: { id: run.id, legalEntity: entity.displayName, periodKey: run.periodKey, from: run.periodFrom, to: run.periodTo, paymentDate: run.paymentDate, runKind: run.runKind, revision: run.revision, engagement: run.engagement, inputSetHash: set?.contentHash ?? null },
    people: [...byPerson].map(([relationshipId, item]) => {
      const employment = item.facts.find(fact => fact.factType === 'people.employment')?.detail ?? {};
      return {
        relationshipId,
        name: names.get(item.personId) ?? '',
        registrationNumber: employment.registrationNumber ?? null,
        category: employment.category ?? null,
        start: employment.start ?? null,
        end: employment.end ?? null,
        facts: item.facts.filter(fact => fact.factType !== 'people.employment').map(fact => ({ type: fact.factType, qualifier: fact.qualifier, quantity: fact.quantity, unit: fact.unit, from: fact.segmentFrom, to: fact.segmentTo })),
        lines: item.lines.map((line) => {
          const element = elements.get(line.elementId);
          return {
            processorCode: codes.get(line.elementId) ?? null,
            element: element ? `${element.code} ${nameIn(element.names, 'pt-br')}`.trim() : line.elementId,
            quantity: line.quantity,
            unit: line.unit,
            from: line.segmentFrom,
            to: line.segmentTo,
            amount: line.valueAmount,
            currency: line.valueCurrency,
            originPeriod: line.originPeriod,
            classificationId: line.classificationId,
            reference: line.referenceAmount ? `${line.referenceAmount} ${line.referenceCurrency ?? ''}/${line.referenceUnit ?? ''}` : null,
            source: line.source,
            derivation: line.derivation,
          };
        }),
      };
    }),
    changes: changesBetween(before, lines),
    waivedFindings: ((set?.findings ?? []) as Readonly<Record<string, unknown>>[]).filter(item => item.waiver !== null).map(item => ({ key: item.key, checkId: item.checkId })),
  };
  const content = html(snapshot, { title: `Payroll package ${run.periodKey}`, entity: entity.displayName });
  await ctx.tx.update(payrollPackage)
    .set({ state: 'ready', content, fileSha256: createHash('sha256').update(content, 'utf8').digest('hex'), renderedAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(payrollPackage.organizationId, ctx.organization.id), eq(payrollPackage.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'payroll.payroll_package.rendered',
    subject: { kind: payrollPackageKind, id: row.id, legalEntityId: run.legalEntityId },
    changes: [{ table: payrollPackage, id: row.id, fields: [payrollPackage.state, payrollPackage.fileSha256] }],
  });
  await publish(ctx, packageIssued, {
    subject: { kind: payrollRunKind, id: run.id },
    data: { runId: run.id, legalEntityId: run.legalEntityId, revision: run.revision, periodKey: run.periodKey, runKind: run.runKind, packageId: row.id },
  });
}

export interface PackageView {
  readonly id: Id;
  readonly revision: number;
  readonly state: 'rendering' | 'ready';
  readonly contentHash: string;
  readonly supersedesHash: string | null;
  /** SHA-256 of the rendered file, once rendered. */
  readonly fileSha256: string | null;
  readonly renderedAt: string | null;
  readonly dispatches: readonly { readonly id: Id; readonly channel: string; readonly recipient: string; readonly at: string; readonly recordedBy: string; readonly onBehalfOf: string | null }[];
  readonly refused: boolean;
}

/** The packages of a run, newest revision first, with their dispatches. */
export async function packagesOf(ctx: OperationContext, runId: Id): Promise<PackageView[]> {
  const rows = await ctx.tx.select({
    id: payrollPackage.id,
    revision: payrollPackage.revision,
    state: payrollPackage.state,
    contentHash: payrollPackage.contentHash,
    supersedesHash: payrollPackage.supersedesHash,
    fileSha256: payrollPackage.fileSha256,
    renderedAt: payrollPackage.renderedAt,
  }).from(payrollPackage)
    .where(and(eq(payrollPackage.organizationId, ctx.organization.id), eq(payrollPackage.runId, runId)))
    .orderBy(desc(payrollPackage.revision));
  const dispatches = rows.length === 0
    ? []
    : await ctx.tx.select({ id: payrollDispatch.id, packageId: payrollDispatch.packageId, channel: payrollDispatch.channel, recipient: payrollDispatch.recipient, at: payrollDispatch.at, recordedBy: payrollDispatch.recordedBy, onBehalfOf: payrollDispatch.onBehalfOf })
        .from(payrollDispatch)
        .where(and(eq(payrollDispatch.organizationId, ctx.organization.id), inArray(payrollDispatch.packageId, rows.map(row => row.id)), isNotNull(payrollDispatch.at)));
  const refusals = rows.length === 0
    ? []
    : await ctx.tx.select({ packageId: payrollRefusal.packageId }).from(payrollRefusal)
        .where(and(eq(payrollRefusal.organizationId, ctx.organization.id), inArray(payrollRefusal.packageId, rows.map(row => row.id))));
  return rows.map(row => ({
    id: row.id,
    revision: row.revision,
    state: row.state,
    contentHash: row.contentHash,
    supersedesHash: row.supersedesHash,
    fileSha256: row.fileSha256,
    renderedAt: row.renderedAt,
    dispatches: dispatches.filter(item => item.packageId === row.id).map(({ packageId: _packageId, ...item }) => item),
    refused: refusals.some(item => item.packageId === row.id),
  }));
}

interface PackageReader {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly detail: Readonly<Record<string, unknown>>;
}

/**
 * The rendered file of a package, for the processor or the analyst who sends it: refused while it
 * renders, and refused (`no_access`) unless the reader reaches every relationship of the package
 * under `huvela.payroll.exchange` with `payroll_financial`. The read of those relationships is the
 * access-log entry that records who took the package.
 */
export const packageFile = defineQuery('payroll.packageFile', async (ctx, input: { packageId: Id }): Promise<{ readonly name: string; readonly html: string; readonly sha256: string }> => {
  const [row] = await ctx.tx.select().from(payrollPackage)
    .where(and(eq(payrollPackage.organizationId, ctx.organization.id), eq(payrollPackage.id, input.packageId)))
    .limit(1);
  if (!row) throw notFound('payroll_package');
  if (row.state !== 'ready' || row.content === null || row.fileSha256 === null) throw refuse('domain_rule_violated', 'package_rendering');
  const run = await findRun(ctx, row.runId);
  const everyone = await ctx.tx.selectDistinct({ relationshipId: payrollInputFact.relationshipId }).from(payrollInputFact)
    .where(and(eq(payrollInputFact.organizationId, ctx.organization.id), eq(payrollInputFact.setId, row.inputSetId)));
  const read = await readWithAccess<PackageReader>(ctx, {
    capability: 'huvela.payroll.exchange',
    subjectKind: payrollInputFactKind,
    subject: { person: payrollInputFact.personId, relationship: payrollInputFact.relationshipId, legalEntity: payrollInputFact.legalEntityId },
    tables: [payrollInputFact],
    query: ({ where, select }) => ctx.tx.select({ id: payrollInputFact.id, relationshipId: payrollInputFact.relationshipId, detail: payrollInputFact.detail, ...select })
      .from(payrollInputFact)
      .where(and(eq(payrollInputFact.organizationId, ctx.organization.id), eq(payrollInputFact.setId, row.inputSetId), eq(payrollInputFact.factType, 'people.employment'), where))
      .orderBy(asc(payrollInputFact.relationshipId)) as unknown as Promise<readonly PackageReader[]>,
  });
  const reached = new Set(read.filter(item => !item.accessHidden.includes('detail')).flatMap(item => (item.relationshipId ? [item.relationshipId] : [])));
  if (everyone.some(item => !reached.has(item.relationshipId))) {
    throw new HuvelaError('no_access', { i18nKey: 'huvela.payroll.errors.package_not_covered', message: 'payroll: the package lists people outside the reader\'s access', details: { rule: 'package_not_covered' } });
  }
  return { name: `payroll-${run.periodKey}-${run.runKind}-r${row.revision}.html`, html: row.content, sha256: row.fileSha256 };
});
