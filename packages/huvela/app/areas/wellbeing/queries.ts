import { useHuvelaCommand, useHuvelaQuery } from '../../kernel/screens';

export const BASE = '/api/huvela/ui/wellbeing';
export const CATEGORIES = ['physical_activity', 'financial_education', 'social', 'general_talks', 'mental_health_support', 'addiction', 'smoking_cessation', 'vaccination', 'screening', 'chronic_conditions', 'weight'] as const;
export const KINDS = ['information', 'enrolment', 'confidential_service'] as const;
export interface Programme {
  id: string;
  title: string;
  description: string;
  category: typeof CATEGORIES[number];
  kind: typeof KINDS[number];
  startsOn: string;
  endsOn: string;
  link: string | null;
}
export interface ManagedProgramme extends Programme {
  providerId: string;
  capacity: number | null;
  audienceVersionId: string;
  interest: 'none' | 'open' | 'closed';
  version: number;
}
export interface Enrolment {
  id: string;
  programmeId: string;
  title: string;
  state: 'enrolled' | 'waiting' | 'withdrawn';
}

export function useWellbeingList<T>(path: string, programmeId?: string) {
  return useHuvelaQuery<T[]>(`${BASE}/${path}`, { query: programmeId ? { programmeId } : undefined, isEmpty: rows => rows.length === 0 });
}

export function useWellbeingCommand<I>(path: string) {
  return useHuvelaCommand<I, unknown>('POST', `${BASE}/${path}`);
}
