import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const BASE = '/api/huvela/ui/journeys/alumni';
export const interests = ['news', 'openings', 'rehire_contact'] as const;
export type Interest = typeof interests[number];
export interface Member {
  id: string;
  email: string | null;
  phone: string | null;
  interests: readonly Interest[];
  expiresOn: string;
  version: number;
}
interface Portal {
  membership: Member | null;
  terms: readonly { id: string; title: string | null; accepted: boolean }[];
  receipts: readonly { id: string; title: string | null; issuedAt: string | null }[];
}

export const useMembers = (filter: () => Interest | undefined) => useHuvelaQuery<Member[]>(BASE, { query: () => ({ interest: filter() }), isEmpty: rows => !rows.length });
export const useFormerPortal = () => useHuvelaQuery<Portal>(`${BASE}/mine`);
export const useMembershipCommands = () => ({
  enrol: useHuvelaCommand<{ requestId: string; email: string | null; phone: string | null; interests: Interest[] }, { id: string }>('POST', `${BASE}/enrol`),
  withdraw: useHuvelaCommand<Record<string, never>, unknown>('POST', `${BASE}/withdraw`),
});
export function exportLink(reason: string, interest?: Interest): string {
  const params = new URLSearchParams({ reason });
  if (interest) params.set('interest', interest);
  return `${BASE}/export?${params}`;
}
