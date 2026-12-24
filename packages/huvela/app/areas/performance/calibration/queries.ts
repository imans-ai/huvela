import { type MaybeRefOrGetter, toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { LocalizedText } from '../reviews/types';

const base = '/api/huvela/ui/performance/calibration';
export interface SessionCard { id: string; name: string; cycleId: string; state: 'draft' | 'open' | 'concluded'; version: number; facilitates: boolean }
type Label = { code: string; name: LocalizedText };
export interface Board {
  id: string;
  name: string;
  state: SessionCard['state'];
  version: number;
  facilitates: boolean;
  notes: string | null;
  matrixId: string | null;
  labels: Label[];
  potentialLabels: Label[];
  proposers: { id: string; name: string }[];
  distribution: { code: string; count: number; actual: number; guideline: number | null }[];
  reviews: {
    id: string; displayName: string; state: string; flags: string[]; overall: string | null; decided: string | null; suggested: string | null; summary: string; addressed: boolean;
    sections: { id: string; title: LocalizedText; rating: string | null }[];
    talent: { potential: string | null; trail: { id: string; action: string; previous: string | null; value: string | null; reason: string | null; proposedBy: string | null; recordedAt: string }[] } | null;
  }[];
}

type Axis = { code: string; name?: LocalizedText };
export interface MatrixView {
  id: string;
  name: LocalizedText;
  definition: { rows: Axis[]; columns: Axis[]; cells: { row: string; column: string; name: LocalizedText; caption?: LocalizedText }[] };
  entries: { reviewId: string; name: string; placement: { state: 'unplaced' } | { state: 'placed'; row: string; column: string }; stale: boolean }[];
}

export const useCalibrationSessions = () => useHuvelaQuery<SessionCard[]>(base, { isEmpty: rows => rows.length === 0 });
export const useTalentDefinitions = () => useHuvelaQuery<{ scales: { id: string; name: LocalizedText }[]; matrices: { id: string; name: LocalizedText }[] }>('/api/huvela/ui/performance/templates/talent');
export const useCalibrationBoard = (sessionId: MaybeRefOrGetter<string>) => useHuvelaQuery<Board>(`${base}/board`, { query: () => ({ sessionId: toValue(sessionId) }) });
export const useTalentMatrix = (filters: MaybeRefOrGetter<{ cycleId?: string; sessionId?: string; personId?: string }>) => useHuvelaQuery<MatrixView[]>(`${base}/matrix`, { query: filters, isEmpty: rows => rows.length === 0 });

type SessionAction = { sessionId: string } & (
  { action: 'open' | 'conclude' }
  | { action: 'notes'; notes: string | null }
  | { action: 'confirm'; reviewId: string }
  | { action: 'sendBack'; reviewId: string; reason: string }
  | { action: 'decision'; reviewId: string; field: 'overall' | 'potential'; newValue: string; proposedBy: string; justification: string }
);
export const useCalibrationCommands = () => useHuvelaCommand<SessionAction | { action: 'save'; cycleId: string; name: string; reviewIds: string[]; guideline?: Record<string, number> }, { id: string }>('POST', base);
