import { z } from 'zod';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { defineWorkKind } from '../../../kernel/scheduler';
import { refuse } from '../surveys/kinds';

export interface JourneyTrigger {
  readonly key: string;
  readonly labelKey: string;
  readonly milestones: readonly { readonly key: string; readonly delayDays: number }[];
  readonly maxLatenessDays: number;
  /** An exit may be answered after the employment ends, and never loses to the cap. */
  readonly exit?: boolean;
}

const triggers = new Map<string, JourneyTrigger>();

export function registerJourneyTrigger(trigger: JourneyTrigger): void {
  if (!/^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/.test(trigger.key)
    || !trigger.labelKey || !trigger.milestones.length
    || !Number.isInteger(trigger.maxLatenessDays) || trigger.maxLatenessDays < 0 || trigger.maxLatenessDays > 90
    || trigger.milestones.some(({ key, delayDays }) => !/^[a-z0-9_]+$/.test(key) || !Number.isInteger(delayDays) || delayDays < 0 || delayDays > 366)
    || new Set(trigger.milestones.map(({ key }) => key)).size !== trigger.milestones.length) {
    throw new TypeError(`Invalid climate journey trigger: ${trigger.key}`);
  }
  const previous = triggers.get(trigger.key);
  if (previous && previous !== trigger) throw new TypeError(`Duplicate climate journey trigger: ${trigger.key}`);
  triggers.set(trigger.key, trigger);
}

export function triggerOf(key: string): JourneyTrigger {
  const trigger = triggers.get(key);
  if (!trigger) throw refuse('invalid_input', 'journey_trigger_unknown', ['triggerKey']);
  return trigger;
}

export const availableJourneyTriggers = () => [...triggers.values()].map(({ key, labelKey }) => ({ key, labelKey }));

export const journeyOccurrenceKind = defineSubjectKind('climate_journey_occurrence');
export const journeyAdmit = defineWorkKind('climate.journeyAdmit', z.object({ occurrenceId: Id.schema }));
export const journeyClose = defineWorkKind('climate.journeyClose', z.object({ windowId: Id.schema }));

const shipped = (key: string, label: string, delays: readonly number[], exit = false): JourneyTrigger => ({
  key,
  labelKey: `huvela.climate.journeys.triggers.${label}`,
  milestones: delays.map(delayDays => ({ key: `day_${delayDays}`, delayDays })),
  maxLatenessDays: 14,
  exit,
});

export const onboardingTrigger = shipped('people.hired', 'onboarding', [30, 60, 90]);
export const exitTrigger = shipped('journeys.exit', 'exit', [0], true);
export const jobChangeTrigger = shipped('people.job_changed', 'job_change', [30, 90]);
export const returnTrigger = shipped('time-off.returned', 'returned', [0]);
