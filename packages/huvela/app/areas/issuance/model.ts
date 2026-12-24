export const api = '/api/huvela/ui/issuance';
export const copy = 'huvela.issuance';

export interface Option { id: string; label: string; sizes?: string[] }
export interface Due { source: string; key: string; kind: string; label: string; reason: string; options: Option[]; size?: string | null; needsGuidance?: boolean; quantity?: number; conditions?: { value: string; labelKey: string }[] }
export interface Pick { source: string; key: string; optionId?: string; quantity: number; size?: string; guidance?: string; exceptionReason?: string; condition?: string }
export interface Held { ownerRef: string; label: string; kind: string; quantity?: number; size?: string | null; acceptanceId?: string | null }
export interface Line { id: string; label: string; kind: string; state: string; quantity: number; size: string | null; acceptanceId: string | null; acceptanceState: string | null; outcome: string | null }
export interface Sitting { id: string; relationshipId: string; performedAt: string; place: string; version: number; state: string; lines: Line[] }
export interface Statement { request: { id: string; title?: string }; statement: string; content: { kind: 'html'; html: string } | { kind: 'file'; link: { url: string }; fileName: string }; builtIn: boolean }
export interface Printout extends Sitting { workerName: string | null; statements: Statement[] }
export interface Pending { id: string; name: string | null; age: number; performedAt: string; kinds: string[]; awaiting: number; disputed?: { id: string; label: string }[]; awaitingLogin?: boolean; overdue?: boolean; outcome?: string | null; version?: number; canRemind: boolean }
