/**
 * What a reader may see of the items about a person (ADR 0033). The agenda never decides access
 * itself: for each Data Class it asks the access kernel's `readWithAccess` over a stand-in row per
 * item subject (its Person, relationship and Legal Entity) under the capability
 * `huvela.agenda.view`, and an item whose detail comes back is shown whole. Any other item about a
 * person shows its date, its Legal Entity and "restricted item"; a `health_clinical` item is
 * omitted. The access log records what was shown. Items about no one are Organization facts and
 * need only the Host Permission.
 */
import { sql } from 'drizzle-orm';
import { pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { type DataClass, readWithAccess } from '../access';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { AGENDA_VIEW, agendaItemKind, itemId } from './kinds';
import type { AgendaItem } from './ports';
import { agendaMark } from './schema';

/** How a reader sees an item about a person. */
export type ItemVisibility = 'full' | 'restricted' | 'omitted';

/** A stand-in row per item subject, so the access predicates can be evaluated on it. */
const itemSubject = pgTable('agenda_item_subject', {
  id: uuid('id'),
  personId: uuid('person_id'),
  relationshipId: uuid('relationship_id'),
  legalEntityId: uuid('legal_entity_id'),
  detail: text('detail'),
});

const STAND_IN = sql.raw('"agenda_item_subject"("id", "person_id", "relationship_id", "legal_entity_id", "detail")');

interface Candidate {
  readonly id: Id;
  readonly item: AgendaItem;
}

/** The ids of the candidates whose detail the reader may see under one Data Class. */
async function readableUnder(ctx: OperationContext, dataClass: DataClass, candidates: readonly Candidate[]): Promise<Set<Id>> {
  const values = sql.join(candidates.map(({ id, item }) => sql`(${id}::uuid, ${item.subject?.personId ?? null}::uuid, ${item.subject?.relationshipId ?? null}::uuid, ${item.legalEntityId}::uuid, 'shown')`), sql`, `);
  const rows = await readWithAccess(ctx, {
    capability: AGENDA_VIEW,
    subjectKind: agendaItemKind,
    subject: { person: itemSubject.personId, relationship: itemSubject.relationshipId, legalEntity: itemSubject.legalEntityId },
    // The rows are the stand-ins; the mark table only lends the access kernel a tenant table, none of its columns is read.
    tables: agendaMark,
    fields: { detail: [dataClass] },
    describe: { purpose: 'agenda' },
    query: async ({ where, select }) => {
      const result = await ctx.tx.execute(sql`select ${itemSubject.id} as "id", ${itemSubject.detail} as "detail", ${select.accessRules} as "accessRules", ${select.accessPersonId} as "accessPersonId" from (values ${values}) as ${STAND_IN} where ${where}`);
      return (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as { id: Id; detail: string }[];
    },
  });
  return new Set(rows.filter(row => row.detail === 'shown').map(row => row.id));
}

/**
 * How the reader sees each item, by index: items about no one are `full`; a `health_clinical` item
 * is `omitted`; the others are `full` when the access kernel lets the detail of their class through.
 */
export async function visibilityOf(ctx: OperationContext, items: readonly AgendaItem[]): Promise<ItemVisibility[]> {
  const visibility: ItemVisibility[] = items.map((item) => {
    if (item.dataClass === 'health_clinical') return 'omitted';
    return item.subject?.personId ? 'restricted' : 'full';
  });
  const byClass = new Map<DataClass, { index: number; candidate: Candidate }[]>();
  items.forEach((item, index) => {
    if (visibility[index] !== 'restricted') return;
    const dataClass = item.dataClass ?? 'directory';
    const list = byClass.get(dataClass) ?? [];
    list.push({ index, candidate: { id: itemId(item.family, item.key), item } });
    byClass.set(dataClass, list);
  });
  for (const [dataClass, entries] of byClass) {
    const readable = await readableUnder(ctx, dataClass, entries.map(entry => entry.candidate));
    for (const entry of entries) {
      if (readable.has(entry.candidate.id)) visibility[entry.index] = 'full';
    }
  }
  return visibility;
}
