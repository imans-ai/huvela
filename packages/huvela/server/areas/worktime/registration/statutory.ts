import { createHash } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { covers, readAggregate } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { packFor, portFor } from '../../../kernel/country';
import type { SigningHolder } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { newId } from '../../../kernel/ids';
import { employmentContext, getEstablishment, getLegalEntity, listEstablishments } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { relationshipsIn, traits } from '../../people';
import { inspectionAfdFiles, programRegistrations, recorders } from '../../timeclock';
import { arrangement } from '../arrangements';
import { findPeriod } from '../closing/calendars';
import { timePeriods } from '../closing';
import { renderStatement } from '../closing/domain/statement';
import { worktimeTimeSheet } from '../closing/schema';
import { appendClosedSheet } from './sheet-records';
import { type AejInput, filesPort } from './ports';
import { worktimeStatutoryFile } from './schema';

const INSPECT = 'huvela.timeclock.inspect';
const CLASSES = ['time', 'directory', 'personal_identity'] as const;
export interface StatutoryInput {
  readonly kind: 'aej';
  readonly establishmentId: Id;
  readonly timePeriodId: Id;
  readonly signer?: SigningHolder;
}

export interface InspectionFile {
  readonly name: string;
  readonly sha256: string;
  /** Exact bytes, base64-encoded. */
  readonly content: string;
}

export interface InspectionManifest {
  readonly version: number;
  readonly establishmentId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly generatedAt: string;
  readonly files: readonly Pick<InspectionFile, 'name' | 'sha256'>[];
}

export interface StatutoryArtifact extends InspectionFile {
  readonly draft: boolean;
  readonly signature: InspectionFile | null;
  readonly packRelease: string;
  readonly sheetVersions: readonly Id[];
  readonly exclusions: readonly { relationshipId: Id; reason: 'managerial_recorder' | 'exempt' | 'no_arrangement' | 'sheet_not_closed' | 'no_formal_marks' | 'identity_missing' | 'recording_incomplete' }[];
  readonly warnings: readonly { code: 'establishment_without_formal_recorder' | 'control_basis_missing' | 'program_registration_missing'; date?: LocalDate; relationshipId?: Id }[];
}

const evidence = (name: string, bytes: Uint8Array): InspectionFile => ({
  name, sha256: createHash('sha256').update(bytes).digest('hex'), content: Buffer.from(bytes).toString('base64'),
});
const json = (name: string, data: unknown) => evidence(name, Buffer.from(JSON.stringify(data, null, 2)));

async function issue(ctx: CommandContext, input: StatutoryInput, bundle: boolean) {
  if (!ctx.can(INSPECT)) throw new HuvelaError('no_permission');
  if (input.kind !== 'aej') throw new HuvelaError('unsupported');
  const period = await findPeriod(ctx, input.timePeriodId);
  const place = await getEstablishment(ctx, { id: input.establishmentId, on: period.endsOn });
  if (period.legalEntityId !== place.legalEntityId || (period.establishmentId && period.establishmentId !== place.id)) {
    throw new HuvelaError('invalid_input', { details: { rule: 'inspection_period_mismatch' } });
  }
  const employer = await getLegalEntity(ctx, { id: place.legalEntityId });
  const country = { country: employer.country };
  const port = portFor(country, filesPort, period.endsOn);
  const scope = { legalEntityIds: [place.legalEntityId] };
  const read = await readAggregate(ctx, {
    capability: INSPECT,
    scope,
    classes: CLASSES,
    logAllClasses: true,
    subjectKind: 'worktime_time_sheet',
    subject: { person: worktimeTimeSheet.personId, relationship: worktimeTimeSheet.relationshipId, legalEntity: worktimeTimeSheet.legalEntityId },
    describe: { establishmentId: place.id, timePeriodId: period.id },
    query: async ({ where }) => {
      const recordersHere = (await recorders(ctx, {})).items.filter(r => r.legalEntityId === place.legalEntityId
        && (r.establishmentId === null || r.establishmentId === place.id));
      const registrations = await programRegistrations(ctx, place.legalEntityId);
      const program = registrations.filter(row => row.program === 'treatment').at(-1)?.details ?? null;
      const population = new Map<Id, LocalDate>();
      const otherPlace = new Set<Id>();
      const warnings: StatutoryArtifact['warnings'][number][] = [];
      if (!program) warnings.push({ code: 'program_registration_missing' });
      for (let date = LocalDate.max(period.startsOn, place.openedOn); date <= period.endsOn; date = LocalDate.addDays(date, 1)) {
        const relationships = await relationshipsIn(ctx, { legalEntityIds: scope.legalEntityIds, on: date, reader: 'organization' });
        let employees = 0;
        let domestic = false;
        for (const rel of relationships) {
          const work = await employmentContext(ctx, { relationshipId: rel.id, date });
          if (work.establishment === 'unknown' || work.establishment.id !== place.id) {
            otherPlace.add(rel.id);
            continue;
          }
          if (!population.has(rel.id)) population.set(rel.id, date);
          if (rel.kind === 'employee') employees += 1;
          if (!domestic && rel.kind === 'employee') domestic = port.domesticCategory((await traits(ctx, { relationshipId: rel.id, date }))?.category ?? '');
        }
        if (port.recorderWarning({ employees, domestic, formalRecorder: recordersHere.some(r => r.classification?.formal) })) {
          warnings.push({ code: 'establishment_without_formal_recorder', date });
        }
      }
      const t = worktimeTimeSheet;
      const sheets = population.size === 0
        ? []
        : await ctx.tx.select().from(t).where(and(where,
            eq(t.organizationId, ctx.organization.id), eq(t.periodId, period.id), eq(t.establishmentId, place.id),
            eq(t.isCurrent, true), eq(t.state, 'closed'), inArray(t.relationshipId, [...population.keys()])))
            .orderBy(asc(t.relationshipId));
      const byRelationship = new Map(sheets.map(sheet => [sheet.relationshipId, sheet]));
      const data = {
        recorders: [] as AejInput['recorders'][number][], workers: [] as AejInput['workers'][number][],
        schedules: [] as AejInput['schedules'][number][], marks: [] as AejInput['marks'][number][], movements: [] as AejInput['movements'][number][],
      };
      const exclusions: StatutoryArtifact['exclusions'][number][] = [];
      const sheetVersions: Id[] = [];
      for (const [relationshipId, date] of population) {
        const basis = await arrangement(ctx, { relationshipId, date });
        const sheet = byRelationship.get(relationshipId);
        if (basis && basis.controlMode !== 'punch' && !basis.controlBasis) warnings.push({ code: 'control_basis_missing', relationshipId });
        const reason = !basis
          ? 'no_arrangement'
          : basis.controlMode === 'exempt'
            ? 'exempt'
            : otherPlace.has(relationshipId)
              ? 'recording_incomplete'
              : !sheet ? 'sheet_not_closed' : await appendClosedSheet(ctx, sheet, recordersHere, data, port);
        if (reason) exclusions.push({ relationshipId, reason });
        else if (sheet) sheetVersions.push(sheet.id);
      }
      const files = bundle
        ? [
            ...sheets.flatMap(sheet => sheet.frozen?.statement && !otherPlace.has(sheet.relationshipId)
              ? [evidence(`statement-${sheet.id}.html`, Buffer.from(renderStatement(sheet.frozen.statement)))]
              : []),
            json('program-registrations.json', registrations),
            json('recorder-agreement-references.json', recordersHere.flatMap(r => r.backing ? [{ recorderId: r.id, ...r.backing }] : [])),
            ...(await inspectionAfdFiles(ctx, { legalEntityId: place.legalEntityId, establishmentId: place.id, from: period.startsOn, to: period.endsOn }))
              .map(f => evidence(`afd-${f.id}-${f.fileName.replace(/[^a-z0-9._-]/gi, '_')}`, Buffer.from(f.content, 'base64'))),
          ]
        : [];
      return { data, exclusions, warnings, sheetVersions, files, program };
    },
  });
  const { data, exclusions, warnings, sheetVersions, files, program } = read.value;
  const issuedAt = ctx.clock.now();
  const bytes = port.serialiseAej({ ...data, registrationKind: place.registrationKind, registrationNumber: place.registrationNumber,
    employer: employer.legalName, from: period.startsOn, to: period.endsOn, generatedAt: issuedAt.replace(/\.\d+Z$/, '+0000'), program });
  const base = `AEJ-${place.registrationNumber}-${period.startsOn}-${period.endsOn}`;
  const signature = program && !exclusions.some(row => ['identity_missing', 'recording_incomplete', 'sheet_not_closed'].includes(row.reason))
    ? await detachedSignature(ctx, { bytes, holder: input.signer ?? 'developer', legalEntityId: place.legalEntityId })
    : null;
  const artifact: StatutoryArtifact = { ...evidence(`${base}${signature ? '' : '-DRAFT'}.txt`, bytes), draft: !signature,
    signature: signature ? evidence(`${base}.txt.p7s`, signature) : null, exclusions, warnings, sheetVersions, packRelease: packFor(country).release };
  const id = newId();
  const contents = bundle
    ? [artifact, ...(artifact.signature ? [artifact.signature] : []),
        json('aej-coverage.json', { exclusions, warnings, sheetVersions }), ...files]
    : [];
  const manifest: InspectionManifest = { version: 1, establishmentId: place.id, from: period.startsOn, to: period.endsOn,
    generatedAt: issuedAt, files: contents.map(({ name, sha256 }) => ({ name, sha256 })) };
  await ctx.tx.insert(worktimeStatutoryFile).values({ id, organizationId: ctx.organization.id, establishmentId: place.id, periodId: period.id,
    issuedAt, artifact: { ...artifact, inspectionManifest: bundle ? manifest : null } });
  await recordAuditEvent(ctx, {
    action: bundle ? 'worktime.inspection.exported' : 'worktime.statutory_file.generated', subject: { kind: 'worktime_time_period', id: period.id, legalEntityId: place.legalEntityId },
    changes: [{ table: worktimeStatutoryFile, id, fields: [worktimeStatutoryFile.establishmentId, worktimeStatutoryFile.periodId] }],
  });
  return { id, artifact, manifest, files: contents };
}

type Sign = (ctx: CommandContext, input: { bytes: Uint8Array; holder: SigningHolder; legalEntityId: Id }) => Promise<Uint8Array | null>;
let detachedSignature: Sign = async () => null;
export function registerStatutorySigner(signer: Sign): void {
  detachedSignature = signer;
}

export const generateStatutoryFile = defineCommand('worktime.generateStatutoryFile', async (ctx, input: StatutoryInput) => {
  const { id, artifact } = await issue(ctx, input, false);
  return { id, ...artifact };
});

export const inspectionExport = defineCommand('worktime.inspectionExport', (ctx, input: Omit<StatutoryInput, 'kind'>) => issue(ctx, { ...input, kind: 'aej' }, true));

export const inspectionOptions = defineQuery('worktime.inspectionOptions', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(INSPECT)) throw new HuvelaError('no_permission');
  const places = await listEstablishments(ctx, { includeInactive: true });
  const items = [];
  const allowed = new Map<Id, boolean>();
  for (const place of places) {
    const permitted = allowed.get(place.legalEntityId) ?? await covers(ctx, { capability: INSPECT, classes: CLASSES, scope: { legalEntityIds: [place.legalEntityId] } });
    allowed.set(place.legalEntityId, permitted);
    if (!permitted) continue;
    items.push({ id: place.id, label: `${place.attributes?.name ?? place.legalEntityName} · ${place.registrationFormatted}`, legalEntityId: place.legalEntityId });
  }
  const periods = (await timePeriods(ctx, {})).filter(period => allowed.get(period.legalEntityId));
  return { items, periods };
});
