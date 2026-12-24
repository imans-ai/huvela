/**
 * Duplicate candidates for a Person or a draft: Persons with a similar name and the same birth
 * date, or the same personal e-mail or phone (once the contact group registers its signals). A
 * restricted query: it needs `huvela.people.manage`, looks only inside the viewer's population, and
 * returns only what is needed to compare. Proposals only: nothing is merged or refused because of
 * them.
 *
 * `draftProposals` is the same search under another capability, for a Person Source (`sources.ts`).
 */
import { type SQL, and, eq, inArray, or } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { civilIdentityNow } from './civil-identity';
import { type DuplicateCandidate, type MatchProbe, type MatchSubject, duplicateCandidates } from './domain/duplicates';
import { displayName } from './domain/names';
import { notFound } from './errors';
import { personToday } from './kinds';
import { nameFor, preferredNamesOf } from './names';
import { contactSignalSources } from './ports';
import { readAboutPersons } from './reach';
import { peopleCivilIdentity, peoplePerson } from './schema';

const CAPABILITY = 'huvela.people.manage';

/** A Person not yet created, as the "new person" form has it. */
export interface DuplicateDraft {
  readonly legalName: string;
  readonly socialName?: string | null;
  readonly birthDate?: LocalDate | null;
  readonly emails?: readonly string[];
  readonly phones?: readonly string[];
}

export type { DuplicateCandidate } from './domain/duplicates';

interface CandidateRow {
  readonly id: Id;
  readonly [field: string]: unknown;
}

async function contactsOf(ctx: OperationContext, personIds: readonly Id[]) {
  const found = new Map<Id, { emails: string[]; phones: string[] }>();
  for (const source of contactSignalSources()) {
    for (const [id, values] of await source.contactsOf(ctx, personIds)) {
      const current = found.get(id) ?? { emails: [], phones: [] };
      found.set(id, { emails: [...current.emails, ...values.emails], phones: [...current.phones, ...values.phones] });
    }
  }
  return found;
}

const draftProbe = (draft: DuplicateDraft): MatchProbe & { personId: null } => ({
  personId: null,
  formalName: displayName({ legalName: draft.legalName, socialName: draft.socialName ?? null }, 'formal'),
  birthDate: draft.birthDate ? LocalDate.parse(draft.birthDate) : null,
  emails: draft.emails ?? [],
  phones: draft.phones ?? [],
});

/** Reads candidates (or the probe's own Person) inside the population, with only the comparison fields. */
async function readCandidates(ctx: OperationContext, condition: SQL | undefined, capability: PermissionCode = CAPABILITY): Promise<CandidateRow[]> {
  const on = personToday(ctx);
  return readAboutPersons<CandidateRow>(ctx, {
    capability,
    tables: peopleCivilIdentity,
    describe: { duplicates: true },
    query: ({ reached, access }) => ctx.tx.select({
      id: peoplePerson.id,
      shortName: peopleCivilIdentity.shortName,
      formalName: peopleCivilIdentity.formalName,
      sortName: peopleCivilIdentity.sortName,
      birthDate: peopleCivilIdentity.birthDate,
      ...access,
    }).from(peoplePerson)
      .innerJoin(peopleCivilIdentity, civilIdentityNow(on))
      .where(and(eq(peoplePerson.organizationId, ctx.organization.id), condition, reached))
      .limit(200) as unknown as Promise<CandidateRow[]>,
  });
}

/**
 * The duplicate candidates of a Person (`personId`) or of a draft, best first: each the other
 * Person's id, everyday name and birth date, the signals that matched and a score.
 */
export const findDuplicateCandidates = defineQuery('people.duplicateCandidates', async (ctx, input: { personId?: Id | null; draft?: DuplicateDraft | null }): Promise<{ readonly candidates: readonly DuplicateCandidate[] }> => {
  let probe: MatchProbe & { personId: Id | null };
  if (input.personId) {
    const [own] = await readCandidates(ctx, eq(peoplePerson.id, input.personId));
    if (!own) throw notFound('person');
    const contacts = (await contactsOf(ctx, [own.id])).get(own.id);
    probe = {
      personId: own.id,
      formalName: (own.formalName ?? null) as string | null,
      birthDate: (own.birthDate ?? null) as LocalDate | null,
      emails: contacts?.emails ?? [],
      phones: contacts?.phones ?? [],
    };
  }
  else {
    const draft = input.draft;
    if (!draft?.legalName?.trim()) return { candidates: [] };
    probe = draftProbe(draft);
  }
  return { candidates: (await proposals(ctx, CAPABILITY, probe)).candidates };
});

/** The proposals for a probe inside the population of a capability, and whether a contact also matched a Person outside it. */
async function proposals(ctx: OperationContext, capability: PermissionCode, probe: MatchProbe & { personId: Id | null }): Promise<DraftProposals> {
  const byContact: Id[] = [];
  for (const source of contactSignalSources()) byContact.push(...await source.personsWith(ctx, { emails: probe.emails, phones: probe.phones }));
  const condition = or(
    probe.birthDate ? eq(peopleCivilIdentity.birthDate, probe.birthDate) : undefined,
    byContact.length > 0 ? inArray(peoplePerson.id, [...new Set(byContact)]) : undefined,
  );
  if (!condition) return { candidates: [], unreachableMatch: false };
  const rows = await readCandidates(ctx, condition, capability);
  const ids = rows.map(row => row.id);
  const [contacts, preferred] = await Promise.all([contactsOf(ctx, ids), preferredNamesOf(ctx, ids)]);
  const subjects: MatchSubject[] = rows.map(row => ({
    personId: row.id,
    everydayName: row.shortName ? nameFor({ shortName: row.shortName as string, formalName: row.formalName as string, sortName: row.sortName as string }, preferred.get(row.id), 'everyday') : '',
    formalName: (row.formalName ?? null) as string | null,
    birthDate: (row.birthDate ?? null) as LocalDate | null,
    emails: contacts.get(row.id)?.emails ?? [],
    phones: contacts.get(row.id)?.phones ?? [],
  }));
  const reached = new Set(ids);
  return {
    candidates: duplicateCandidates(probe, subjects).map(candidate => ({ ...candidate, personId: candidate.personId as Id })),
    unreachableMatch: byContact.some(id => id !== probe.personId && !reached.has(id)),
  };
}

/** Proposals for a draft: only Persons the actor reaches, and a flag naming nobody. */
export interface DraftProposals {
  readonly candidates: readonly DuplicateCandidate[];
  /**
   * Whether the draft's e-mail or phone is also held by a Person outside the actor's reach: "a
   * matching record exists that you cannot open", resolved by someone who reaches it.
   */
  readonly unreachableMatch: boolean;
}

/** The duplicate proposals for a draft, read under `capability` (a Person Source's) instead of `huvela.people.manage`. */
export async function draftProposals(ctx: OperationContext, capability: PermissionCode, draft: DuplicateDraft): Promise<DraftProposals> {
  return proposals(ctx, capability, draftProbe(draft));
}
