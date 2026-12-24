/**
 * What Huvela holds about a Person, for an access request (LGPD art. 18, II; ADR 0011): every
 * declared activity's export handler, across modules and Legal Entities (this module's own declares
 * the holds naming the Person), with the controller of each Legal Entity involved and the Person's
 * retention states. A record readable only by its
 * own subject (self-only) is included: the handlers read their tables directly, not through the
 * access projection, because the answer is owed to the subject whoever compiles it.
 *
 * Needs `huvela.privacy.manage` and a reason (the request it answers); the export is written to the
 * access log with every class it returns.
 */
import type { DataClass } from '../../db/schema/columns';
import { writeAccessLog } from '../audit';
import { HuvelaError } from '../errors';
import { type OperationContext, defineQuery } from '../http';
import { type Id, newId } from '../ids';
import { people } from '../people-port';
import { getLegalEntity } from '../structure';
import type { Instant, LocalDate } from '../time';
import { refuse } from './errors';
import { personExportKind, privacyToday } from './kinds';
import { type OverlayValue, overlaysOn } from './overlay';
import { PRIVACY_MANAGE, requirePermission } from './permissions';
import { declarations } from './registry';
import { type RecordRef, type RetentionView, retentionStatesOf } from './retention';

export interface ExportedActivity {
  readonly module: string;
  readonly activity: string;
  readonly purposeKey: string;
  readonly dataClasses: readonly DataClass[];
  readonly legalBasis: string;
  readonly retention: string;
  /** What the activity's export handler returned. */
  readonly data: unknown;
}

export interface ExportedLegalEntity {
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  /** Per activity with an overlay: who controls it and whom to ask. The Legal Entity controls the rest. */
  readonly overlays: readonly ({ readonly activity: string } & OverlayValue)[];
}

export interface PersonExport {
  /** The export's id, as the access log names it. */
  readonly id: Id;
  readonly personId: Id;
  readonly generatedAt: Instant;
  readonly on: LocalDate;
  readonly activities: readonly ExportedActivity[];
  /** Activities that hold personal data but cannot be exported per Person (anonymous answers), named so the answer says so. */
  readonly notExportable: readonly { readonly module: string; readonly activity: string; readonly purposeKey: string }[];
  readonly legalEntities: readonly ExportedLegalEntity[];
  /** The Person's records whose purpose ended, with their retention. */
  readonly retention: readonly (RecordRef & RetentionView)[];
}

/** The Legal Entities of the Person's relationships today; none when no people adapter is registered yet. */
async function relationshipEntities(ctx: OperationContext, personId: Id, on: LocalDate): Promise<Id[]> {
  try {
    return (await people(ctx).relationshipsOf(ctx, { personId, on })).map(item => item.legalEntityId);
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'unsupported') return [];
    throw error;
  }
}

/** Gathers what every module holds about a Person and logs the export. */
export const exportFor = defineQuery('privacy.exportFor', async (ctx, input: { personId: Id; reason: string }): Promise<PersonExport> => {
  requirePermission(ctx, PRIVACY_MANAGE);
  const reason = input.reason?.trim() || null;
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  const on = privacyToday(ctx);

  const activities: ExportedActivity[] = [];
  const notExportable: PersonExport['notExportable'][number][] = [];
  for (const { module, declaration } of declarations()) {
    if (!declaration.export) {
      notExportable.push({ module, activity: declaration.activity, purposeKey: declaration.purposeKey });
      continue;
    }
    activities.push({
      module,
      activity: declaration.activity,
      purposeKey: declaration.purposeKey,
      dataClasses: [...declaration.dataClasses],
      legalBasis: declaration.legalBasis,
      retention: declaration.retention,
      data: await declaration.export(ctx, input.personId),
    });
  }

  const retention = await retentionStatesOf(ctx, input.personId);
  const entityIds = [...new Set([...await relationshipEntities(ctx, input.personId, on), ...retention.map(item => item.legalEntityId)])];
  const overlays = await overlaysOn(ctx, on);
  const legalEntities: ExportedLegalEntity[] = [];
  for (const id of entityIds) {
    const entity = await getLegalEntity(ctx, { id });
    legalEntities.push({
      legalEntityId: entity.id,
      legalEntityName: entity.displayName,
      overlays: [...overlays.entries()]
        .filter(([key]) => key.startsWith(`${entity.id}:`))
        .map(([key, value]) => ({ activity: key.slice(entity.id.length + 1), ...value })),
    });
  }
  const id = newId();
  await writeAccessLog(ctx, {
    allowedBy: { rule: 'privacy.data_subject_export' },
    access: 'export',
    dataClasses: [...new Set(activities.flatMap(item => item.dataClasses))],
    subjects: { kind: personExportKind, ids: [id], personIds: [input.personId] },
    reason,
  });
  return { id, personId: input.personId, generatedAt: ctx.clock.now(), on, activities, notExportable, legalEntities, retention };
});
