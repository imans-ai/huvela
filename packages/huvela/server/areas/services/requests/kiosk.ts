import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { type IdentifyInput, type Refusal, identify, requireDeviceCapability } from '../../../kernel/devices';
import { HuvelaError } from '../../../kernel/errors';
import { type Command, type CommandContext, defineCommand } from '../../../kernel/http';
import { people } from '../../../kernel/people-port';
import { activeOnly } from '../../../kernel/privacy';
import { timeZoneFor } from '../../../kernel/structure';
import { Instant, TimeZone, today } from '../../../kernel/time';
import { type DeskServiceEntry, findVersion } from '../offer/desk-services';
import { kioskAllowed } from '../offer/domain/desk-service';
import { kioskEntries } from '../offer/kiosk';
import { auditSubject } from './common';
import { requesterState } from './domain/lifecycle';
import { notFound, refuse } from './errors';
import { requestKind } from './kinds';
import { messagesOf } from './lenses';
import { servicesIssuedLetter, servicesRequest } from './schema';
import { fileRequest, submitResult } from './submit';

export const SELF_SERVICE_CAPABILITY = 'services.self_service';

const workerInput = z.object({ code: z.string().trim().min(1).max(100), pin: z.string().regex(/^\d{6}$/) });
export const kioskInputs = {
  worker: workerInput.strict(),
  submit: workerInput.extend({
    serviceKey: z.string().max(80),
    version: z.number().int().positive(),
    answers: z.record(z.string().max(40), z.union([z.string().max(10_000), z.array(z.string().max(40)).max(20)])),
  }).strict(),
};

/** No cached result may bypass a fresh Device and Worker PIN check or persist a personal response. */
function privateCommand<I, O>(command: Command<I, O>): Command<I, O> {
  const run: Command<I, O> = Object.assign((...args: Parameters<Command<I, O>>) => {
    if (args[2]?.idempotencyKey !== undefined || args[2]?.expectedVersion !== undefined) return Promise.reject(refuse('invalid_input', 'kiosk_no_replay'));
    return command(...args);
  }, { operation: command.operation, kind: 'command' as const });
  return Object.freeze(run);
}

async function workerAtKiosk(ctx: CommandContext, input: IdentifyInput) {
  const device = await requireDeviceCapability(ctx, SELF_SERVICE_CAPABILITY);
  const worker = await identify(ctx, { code: input.code, pin: input.pin });
  if (worker.outcome === 'refused') return worker;
  const facts = await people(ctx).employment(ctx, { relationshipId: worker.relationshipId });
  if (!facts || facts.personId !== worker.personId || facts.legalEntityId !== device.legalEntityId) throw notFound('relationship');
  const { zone } = await timeZoneFor(ctx, { legalEntityId: device.legalEntityId, establishmentId: device.establishmentId, on: today(ctx.clock, TimeZone.utc) });
  return { facts, on: Instant.inZone(worker.at, zone).date };
}

type Worker = Exclude<Awaited<ReturnType<typeof workerAtKiosk>>, Refusal>;

function catalogue(entries: readonly DeskServiceEntry[]) {
  return entries.map(({ row, version }) => ({
    key: row.key, labels: row.labels, summaries: row.summaries, form: version.terms.form, version: version.number,
  }));
}

async function history(ctx: CommandContext, worker: Worker, entries: readonly DeskServiceEntry[]) {
  const labels = new Map(entries.map(({ row }) => [row.id, row.labels]));
  if (labels.size === 0) return [];
  const table = servicesRequest;
  const rows = await ctx.tx.select().from(table).where(and(
    eq(table.organizationId, ctx.organization.id), eq(table.requesterPersonId, worker.facts.personId),
    eq(table.legalEntityId, worker.facts.legalEntityId), isNull(table.subjectPersonId),
    eq(table.restricted, false), eq(table.dataClass, 'employment'), inArray(table.serviceId, [...labels.keys()]),
    activeOnly(ctx, { activity: 'services.requests', person: table.dataSubjectPersonId, legalEntity: table.legalEntityId }),
    activeOnly(ctx, { activity: 'services.requests', person: table.dataSubjectPersonId, legalEntity: table.legalEntityId, instance: { kind: requestKind, id: table.id } }),
  )).orderBy(desc(table.updatedAt), desc(table.id)).limit(20);
  const items = [];
  for (const row of rows) {
    if (!kioskAllowed((await findVersion(ctx, row.serviceVersionId)).terms)) continue;
    if (row.intakeVersionId && !kioskAllowed((await findVersion(ctx, row.intakeVersionId)).terms)) continue;
    const messages = await messagesOf(ctx, row.id, ['reply'], true);
    const [letter] = await ctx.tx.select({ messageId: servicesIssuedLetter.messageId }).from(servicesIssuedLetter)
      .where(and(eq(servicesIssuedLetter.organizationId, ctx.organization.id), eq(servicesIssuedLetter.requestId, row.id)));
    // An issued letter can be collected through HR. The kiosk is never a Documents reader.
    const collectLetter = letter !== undefined && messages.some(message => message.id === letter.messageId);
    items.push({
      protocol: row.protocol, labels: labels.get(row.serviceId) ?? {}, state: requesterState(row.state, row.answered), collectLetter,
      replies: messages.filter(message => message.authorKind === 'agent' && !message.relatedRequestId).slice(-3).map(message => message.body),
    });
    await recordAuditEvent(ctx, { action: 'services.request.kiosk_read', subject: auditSubject(row), changes: [] });
  }
  return items;
}

const catalog = privateCommand(defineCommand('services.kioskCatalog', async (ctx, input: IdentifyInput) => {
  const worker = await workerAtKiosk(ctx, input);
  if ('outcome' in worker) return worker;
  return { outcome: 'identified' as const, items: catalogue(await kioskEntries(ctx, worker.facts, worker.on)) };
}));

const myRequests = privateCommand(defineCommand('services.kioskMyRequests', async (ctx, input: IdentifyInput) => {
  const worker = await workerAtKiosk(ctx, input);
  if ('outcome' in worker) return worker;
  return { outcome: 'identified' as const, items: await history(ctx, worker, await kioskEntries(ctx, worker.facts, worker.on)) };
}));

/** One ceremony to open the screen. No reusable server worker session is issued. */
const open = privateCommand(defineCommand('services.kioskOpen', async (ctx, input: IdentifyInput) => {
  const worker = await workerAtKiosk(ctx, input);
  if ('outcome' in worker) return worker;
  const entries = await kioskEntries(ctx, worker.facts, worker.on);
  return { outcome: 'identified' as const, services: catalogue(entries), requests: await history(ctx, worker, entries) };
}));

const submit = privateCommand(defineCommand('services.kioskSubmit', async (ctx, input: IdentifyInput & {
  readonly serviceKey: string;
  readonly version?: number;
  readonly answers: Readonly<Record<string, unknown>>;
}) => {
  const worker = await workerAtKiosk(ctx, input);
  if ('outcome' in worker) return worker;
  const entry = (await kioskEntries(ctx, worker.facts, worker.on)).find(({ row }) => row.key === input.serviceKey);
  if (!entry) throw notFound('service');
  if (input.version !== undefined && input.version !== entry.version.number) {
    throw new HuvelaError('version_conflict', { i18nKey: 'huvela.services.kiosk.errors.kiosk_service_changed' });
  }
  const row = await fileRequest(ctx, {
    service: entry.row, version: entry.version, answers: input.answers,
    plan: { requester: worker.facts, subject: null, openedByPersonId: null, origin: 'kiosk', capture: { mode: 'kiosk' } },
  });
  return { outcome: 'identified' as const, request: await submitResult(ctx, row) };
}));

export const servicesKiosk = Object.freeze({ catalog, myRequests, open, submit });
