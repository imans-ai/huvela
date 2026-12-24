/**
 * The hire's own part (ADR 0081).
 *
 * - `hiringParticipant(ctx)`: the participant facade, the only way "My hiring" learns whom it
 *   serves: `{ caseId, personId, capabilities }` for a signed-in person linked early to the Person
 *   of an open (or formalized, not yet started) Hiring Case, under `huvela.hiring.participate` (the
 *   one capability the `pre_hire` Actor Stage opens); `null` otherwise. A Guest grant will resolve
 *   it later with the same answer.
 * - `myHiring(ctx)`: what the hire reads on "My hiring": each section with their four states, the
 *   values they sent and the reason a section came back, the kit documents asked of them with the
 *   Acceptance Request to answer, the document requests waiting for them and whether they are
 *   Cleared to Start, with the reasons.
 */
import { and, eq, getTableColumns } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { journeysToday } from '../engine/kinds';
import { type CaseRow, type SectionRow, activeCaseOfPerson, currentOpenState, startOf } from './cases';
import { type ClearanceFacts, clearanceFacts } from './clearance';
import type { CaseState } from './domain/model';
import { HIRING_PARTICIPATE, PARTICIPANT_CAPABILITIES, collectionSectionKind } from './kinds';
import { kitRowsOf, liveKit } from './kit';
import { type KitDocumentView, type RequestEntry, type SectionView, kitViews, requestEntries, sectionViews } from './reads';
import { journeysCollectionSection } from './schema';

export interface HiringParticipant {
  readonly caseId: Id;
  readonly personId: Id;
  readonly capabilities: readonly (typeof PARTICIPANT_CAPABILITIES)[number][];
}

/** The viewer's case, when they take part in it now (before the first day); `null` otherwise. */
async function participation(ctx: OperationContext): Promise<{ participant: HiringParticipant; row: CaseRow } | null> {
  if (!ctx.can(HIRING_PARTICIPATE)) return null;
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return null;
  const row = await activeCaseOfPerson(ctx, personId);
  if (!row || row.state === 'drafting' || !row.relationshipId) return null;
  if (row.state === 'formalized') {
    const start = await startOf(ctx, row);
    if (!start || LocalDate.compare(start, journeysToday(ctx)) <= 0) return null;
  }
  try {
    await authorize(ctx, { capability: HIRING_PARTICIPATE, subject: { personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes: ['employment'], selfOnly: true });
  }
  catch (error) {
    if (error instanceof HuvelaError && (error.code === 'no_access' || error.code === 'no_permission')) return null;
    throw error;
  }
  return { participant: { caseId: row.id, personId, capabilities: [...PARTICIPANT_CAPABILITIES] }, row };
}

export const hiringParticipant = defineQuery('journeys.hiringParticipant', async (ctx, _input: Record<string, never>): Promise<HiringParticipant | null> =>
  (await participation(ctx))?.participant ?? null,
);

export interface MyKitDocument extends KitDocumentView {
  /** The Acceptance Request the hire answers in the app, while it is pending. */
  readonly myRequestId: Id | null;
}

export interface MyHiringView {
  readonly participant: HiringParticipant | null;
  readonly state: CaseState | null;
  readonly start: LocalDate | null;
  readonly sections: readonly SectionView[];
  readonly kit: readonly MyKitDocument[];
  readonly requests: readonly RequestEntry[];
  readonly clearance: ClearanceFacts | null;
}

const NOBODY: MyHiringView = { participant: null, state: null, start: null, sections: [], kit: [], requests: [], clearance: null };

export const myHiring = defineQuery('journeys.myHiring', async (ctx, _input: Record<string, never>): Promise<MyHiringView> => {
  const found = await participation(ctx);
  if (!found) return NOBODY;
  const { participant, row } = found;
  const rows = await readWithAccess(ctx, {
    capability: HIRING_PARTICIPATE,
    subjectKind: collectionSectionKind,
    subject: { person: journeysCollectionSection.personId, relationship: journeysCollectionSection.relationshipId, legalEntity: journeysCollectionSection.legalEntityId },
    tables: journeysCollectionSection,
    selfOnly: true,
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(journeysCollectionSection), ...select }).from(journeysCollectionSection)
      .where(and(eq(journeysCollectionSection.organizationId, ctx.organization.id), eq(journeysCollectionSection.caseId, row.id), where)),
  });
  const own = rows as unknown as (SectionRow & { accessHidden: readonly string[] })[];
  const start = await startOf(ctx, row);
  const kit = await kitViews(ctx, liveKit(await kitRowsOf(ctx, [row.id])), row);
  return {
    participant,
    state: await currentOpenState(ctx, row, own),
    start,
    sections: sectionViews(row, own, true),
    kit: kit.map(item => ({
      ...item,
      myRequestId: item.signers.find(signer => signer.personId === participant.personId && signer.state === 'pending')?.requestId ?? null,
    })),
    requests: (await requestEntries(ctx, row)).filter(item => item.state === 'open'),
    clearance: await clearanceFacts(ctx, { relationshipId: row.relationshipId!, date: start ?? journeysToday(ctx) }),
  };
});
