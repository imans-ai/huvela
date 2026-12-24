import { z } from 'zod';
import type { Id } from '../../../kernel/ids';

export const controlLevels = ['elimination', 'substitution', 'engineering', 'administrative', 'protective_equipment'] as const;
export type ControlLevel = typeof controlLevels[number];
export interface Party {
  relationshipId?: Id;
  stub?: { name: string; role: 'visitor' | 'contractor_worker' | 'customer' | 'public'; externalPartyId?: Id };
  role: string;
  injured: boolean;
  injury?: { bodyPart: string; side?: string; nature: string };
}
export interface Witness { relationshipId?: Id; name?: string; statementId?: Id }

const causeInput = z.strictObject({
  level: z.enum(['immediate', 'underlying', 'organisational']),
  barrier: z.enum(controlLevels),
  factor: z.string().trim().min(1),
  text: z.string().trim().min(1),
});
export type Cause = z.infer<typeof causeInput>;
export const parseCauses = (input: unknown) => causeInput.array().min(1).safeParse(input);

export type Reader = 'triager' | 'investigator' | 'injured' | 'reporter' | 'involved' | 'manager' | 'committee' | 'hr';

export function projectOccurrence<R extends { id: Id; state: string; kind: unknown; on: string; establishmentId: Id; place: string | null; measures: string | null; account: string | null; parties: Party[]; witnesses: Witness[] }>(
  row: R, role: Reader, own: Id[], sensitive: boolean, author: boolean,
) {
  const { id, state, kind, on, establishmentId, place, measures, account, parties, witnesses } = row;
  if (role === 'triager' || role === 'investigator') {
    const { parties: _parties, witnesses: _witnesses, ...other } = row;
    return sensitive ? row : { ...other, parties: parties.map(({ role, injured }) => ({ role, injured })), witnesses: [] };
  }
  const status = { id, state };
  if (role === 'reporter' || role === 'involved') return author ? { ...status, account } : status;
  const summary = { ...status, kind, on, establishmentId, place, measures, injured: parties.some(party => party.injured) };
  if (role === 'manager') return summary;
  if (role === 'committee') return { ...summary, parties: parties.map(({ role, injured }) => ({ role, injured })) };
  if (role === 'hr') return sensitive ? { ...summary, injuredRelationships: parties.flatMap(party => party.injured && party.relationshipId ? [party.relationshipId] : []) } : summary;
  return { ...summary, account, parties: parties.filter(party => party.relationshipId && own.includes(party.relationshipId)), witnesses: witnesses.map(() => ({ role: 'witness' })) };
}
