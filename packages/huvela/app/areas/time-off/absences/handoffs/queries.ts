/**
 * The composables of the attendance-gap worklist and the shapes of its routes as the client reads
 * them (mirrors the server; never imported from it).
 */
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';

export type GapDecision = 'justified' | 'unjustified' | 'no_absence';

export interface GapItem {
  readonly key: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly legalEntityId: string;
  readonly date: string;
  readonly expectedSeconds: number | null;
  readonly revision: string;
}

export interface GapWorklist {
  readonly source: 'connected' | 'not_connected' | 'unavailable';
  readonly from: string;
  readonly to: string;
  readonly items: readonly GapItem[];
}

export interface ClassifyPayload {
  readonly gapKey: string;
  readonly relationshipId: string;
  readonly date: string;
  readonly revision: string;
  readonly decision: GapDecision;
  readonly typeCode: string | null;
  readonly note: string | null;
}

const BASE = '/api/huvela/ui/time-off/gaps';

export function useGapWorklist(): HuvelaQuery<GapWorklist> {
  return useHuvelaQuery<GapWorklist>(BASE, { isEmpty: data => data.items.length === 0 });
}

export function useClassifyGap(): HuvelaCommand<ClassifyPayload, { readonly gapKey: string; readonly decision: GapDecision; readonly absenceId: string | null }> {
  return useHuvelaCommand('POST', `${BASE}/classify`);
}
