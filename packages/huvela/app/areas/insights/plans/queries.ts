import type { MetricCell, Unit } from '../../../kernel/analytics';
import type { PlanStatus, PlanView } from '../../../kernel/action-plans';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

export const JUDGEMENTS = ['effective', 'insufficient', 'unknown'] as const;
export type Judgement = (typeof JUDGEMENTS)[number];

interface Review {
  id: string;
  on: string;
  observation: string;
  judgement: Judgement;
  followUpResultId: string;
  followUp: MetricCell;
  change: number | null;
  definitionChanged: boolean;
  populationChange: 'above_threshold' | 'within_threshold' | 'unknown';
}

interface Finding {
  finding: string;
  hypothesis: string | null;
  baselineResultId: string;
  baseline: MetricCell;
  metric: { labelKey: string; version: number };
  unit: Unit;
  reviewOn: string;
  expectedEffect: { target: number } | null;
  reviews: readonly Review[];
  canRecord: boolean;
}

interface OpenPlan {
  title: string;
  baselineResultId: string;
  ownerPersonId: string;
  finding: string;
  hypothesis: string;
  reviewOn: string;
  expectedEffect?: { target: number };
}

const BASE = '/api/huvela/ui/insights/action-plans';
export const useFinding = (id: () => string) => useHuvelaQuery<{ plan: PlanView; finding: Finding | null }>(() => `${BASE}/${id()}`);
export const useOpenPlan = () => useHuvelaCommand<OpenPlan, PlanStatus>('POST', BASE);
export const useRecordReview = (id: () => string) => useHuvelaCommand<{ on: string; observation: string; judgement: Judgement }, { id: string }>('POST', () => `${BASE}/${id()}/reviews`);
