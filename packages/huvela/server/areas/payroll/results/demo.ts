/**
 * Operation group `results`'s part of the `payroll` area's demo, seeded through the group's own
 * commands after the `runs` part:
 *
 * - Taruvel Indústria, last month: the office ("Contábil Aroeira") returns one statement per
 *   person, uploaded by the analyst on its behalf and named with each Registration Number; every
 *   proposal is confirmed and the result accepted (the `statements` part publishes and closes it).
 * - Taruvel Logística, last month: a run handed off the same way, whose return is still in the
 *   matching queue: most files proposed and confirmed, one proposal waiting, one page without a
 *   Registration Number in quarantine, and one person with no file (a `missing` variance).
 *
 * The files are fictional one-page PDFs that say so: no amount, no tax, no bank detail.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type DemoStory, asPersona } from '../../../demo';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { handedOffRun } from '../runs/demo';
import { codesOn } from '../engagements';
import { packagesOf } from '../handoff/package';
import { latestSet, setContent } from '../inputs/collect';
import { type RunRow, findRun } from '../runs/store';
import { acceptResult, confirmStatementMatch, decideVariance, membersOf, receiveResult, runResults } from './results';
import type { ReturnedLine } from './structured';

const OFFICE = 'Contábil Aroeira';

const escape = (text: string): string => text.replace(/[\\()]/g, char => `\\${char}`);

/** A valid one-page PDF showing the lines given (Latin-1, Helvetica), with a correct cross-reference table. */
export function demoPdf(lines: readonly string[]): string {
  const stream = ['BT', '/F1 12 Tf', '56 780 Td', '16 TL', ...lines.map(line => `(${escape(line)}) '`), 'ET'].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1').toString('base64');
}

const statementFile = (input: { registrationNumber: string; periodKey: string; entity: string }) => ({
  name: `holerite_${input.registrationNumber}_${input.periodKey}.pdf`,
  content: demoPdf([
    `${OFFICE} - demonstrativo de pagamento`,
    input.entity,
    `Matrícula ${input.registrationNumber} - competência ${input.periodKey}`,
    'Documento fictício de demonstração, sem valores.',
  ]),
});

/** The run, when the `runs` part got as far as opening it. */
async function existingRun(ctx: CommandContext, runId: Id): Promise<RunRow | null> {
  try {
    return await findRun(ctx, runId);
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'not_found') return null;
    throw error;
  }
}

/** Receives a return for a handed-off run: one file per member but the ones left out, plus extra loose pages. */
async function receive(ctx: CommandContext, input: { runId: Id; entity: string; leaveOut: number; loosePages: readonly string[]; structured?: boolean }): Promise<boolean> {
  const run = await existingRun(ctx, input.runId);
  if (run?.state !== 'handed_off') return false;
  const members = (await membersOf(ctx, run)).filter(member => member.registrationNumber);
  const kept = members.slice(0, Math.max(0, members.length - input.leaveOut));
  const files = [
    ...kept.map(member => statementFile({ registrationNumber: member.registrationNumber!, periodKey: run.periodKey, entity: input.entity })),
    ...input.loosePages.map(name => ({ name, content: demoPdf([`${OFFICE} - página avulsa do lote`, input.entity, 'Documento fictício de demonstração.']) })),
  ];
  if (files.length === 0) return false;
  const [pkg] = input.structured ? await packagesOf(ctx, run.id) : [];
  let structured;
  if (pkg) {
    const frozen = await latestSet(ctx, run.id, ['frozen']);
    const codes = await codesOn(ctx, { engagementId: run.engagement.engagementId, date: run.periodFrom });
    const registrations = new Map(kept.map(member => [member.relationshipId, member.registrationNumber!]));
    const lines: ReturnedLine[] = [];
    for (const line of frozen ? (await setContent(ctx, frozen.id)).lines : []) {
      const registrationNumber = registrations.get(line.relationshipId);
      const processorCode = codes.get(line.elementId);
      if (!processorCode || !registrationNumber || line.source !== 'pay' || line.quantity === null || !line.unit) continue;
      lines.push({ legalEntityId: run.legalEntityId, registrationNumber, processorCode,
        quantity: lines.length === 0 ? '1' : line.quantity, unit: line.unit, from: line.segmentFrom, to: line.segmentTo, originPeriod: line.originPeriod });
    }
    if (lines.length) structured = { packageId: pkg.id, lines };
  }
  await receiveResult(ctx, { runId: run.id, files, ...(structured ? { structured } : {}), onBehalfOf: OFFICE, note: 'Holerites enviados pelo escritório por e-mail.' });
  return true;
}

/** The Host Permissions of the payroll personas' Host Role in the demo. */
export const PAYROLL_PERSONA_PERMISSIONS: readonly PermissionCode[] = [
  'huvela.people.view', 'huvela.payroll.view', 'huvela.payroll.prepare', 'huvela.payroll.exchange', 'huvela.payroll.publish', 'huvela.payroll_financial.read',
  'huvela.documents.view', 'huvela.documents.manage',
];

/**
 * Runs `act` for each relationship as the payroll analyst, and the analyst's own as the
 * administrator: nobody works on their own pay through a Grant. Persona Grants come from the
 * reference profiles (payroll analyst and administrator, with the codes this area adds to them).
 */
export async function asPayroll(ctx: CommandContext, story: DemoStory, relationshipIds: readonly Id[], act: (as: CommandContext, relationshipId: Id) => Promise<unknown>): Promise<void> {
  const analyst = story.persona('payroll_analyst');
  const others = relationshipIds.filter(id => id !== analyst.relationshipId);
  const own = relationshipIds.filter(id => id === analyst.relationshipId);
  await asPersona(ctx, { story, persona: 'payroll_analyst', permissions: PAYROLL_PERSONA_PERMISSIONS }, async (as) => {
    for (const id of others) await act(as, id);
  });
  if (own.length === 0) return;
  await asPersona(ctx, { story, persona: 'administrator', permissions: PAYROLL_PERSONA_PERMISSIONS }, async (as) => {
    for (const id of own) await act(as, id);
  });
}

/** Confirms the proposals of the run's open version, leaving the last `leave` of them waiting. */
async function confirmProposals(ctx: CommandContext, story: DemoStory, runId: Id, leave = 0): Promise<void> {
  const proposals = await asPersona(ctx, { story, persona: 'payroll_analyst', permissions: PAYROLL_PERSONA_PERMISSIONS }, async (as) => {
    const [open] = await runResults(as, { runId });
    return (open?.matches ?? []).filter(match => match.state === 'proposed' && match.relationshipId !== null);
  }) ?? [];
  const chosen = proposals.slice(0, Math.max(0, proposals.length - leave));
  const byRelationship = new Map(chosen.map(match => [match.relationshipId!, match.id]));
  await asPayroll(ctx, story, [...byRelationship.keys()], async (as, relationshipId) => {
    const matchId = byRelationship.get(relationshipId);
    if (matchId) await confirmStatementMatch(as, { matchId, action: 'confirm' });
  });
}

/** Accepts from the processor every open variance of the run's open version (people the office returned no statement for). */
async function acceptMissing(ctx: CommandContext, story: DemoStory, runId: Id, reason: string): Promise<void> {
  const open = await asPersona(ctx, { story, persona: 'payroll_analyst', permissions: PAYROLL_PERSONA_PERMISSIONS }, async (as) => {
    const [version] = await runResults(as, { runId });
    return (version?.variances ?? []).filter(variance => variance.resolution === null && variance.relationshipId !== null);
  }) ?? [];
  const byRelationship = new Map(open.map(variance => [variance.relationshipId!, variance.id]));
  await asPayroll(ctx, story, [...byRelationship.keys()], async (as, relationshipId) => {
    const varianceId = byRelationship.get(relationshipId);
    if (varianceId) await decideVariance(as, { varianceId, resolution: 'accepted_from_processor', reason });
  });
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const industria = story.legalEntity('legal-entity:taruvel-industria');
    const previous = story.id('payroll:run:industria:previous');
    if (await receive(ctx, { runId: previous, entity: industria.legalName, leaveOut: 0, loosePages: [] })) {
      await confirmProposals(ctx, story, previous);
      await acceptMissing(ctx, story, previous, 'Sem holerite neste mês, confirmado com o escritório.');
      const [open] = await runResults(ctx, { runId: previous });
      if (open && open.blockers.length === 0) await acceptResult(ctx, { runId: previous });
    }
    const logistica = story.legalEntity('legal-entity:taruvel-logistica');
    await handedOffRun(ctx, story, { key: 'logistica:previous', legalEntityId: logistica.id, periodDate: story.date({ months: -1 }) });
    const queued = story.id('payroll:run:logistica:previous');
    // A structured return authorizes each line and variance, including restricted deductions.
    const received = await asPersona(ctx, {
      story, persona: 'payroll_analyst', permissions: [...PAYROLL_PERSONA_PERMISSIONS, 'huvela.payroll_restricted.manage'],
    }, as => receive(as, { runId: queued, entity: logistica.legalName, leaveOut: 1, loosePages: ['lote-logistica-pagina-12.pdf'], structured: true }));
    if (received) {
      await confirmProposals(ctx, story, queued, 1);
    }
  },
};
