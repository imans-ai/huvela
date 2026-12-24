import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../../kernel/time';
import { AT_END, activitiesOutOfUse, inUse, reactivates, stageOn } from './stages';

const day = (text: string) => LocalDate.parse(text);
const ended = (end: string) => ({ recordState: 'confirmed' as const, end: day(end) });
const open = { recordState: 'confirmed' as const, end: null };

describe('the stage of a record after the last relationship ends', () => {
  it('is active while a relationship is in force, still to end, a draft, or when there never was one', () => {
    expect(stageOn([open], day('2026-01-01'), 180).stage).toBe('active');
    expect(stageOn([{ recordState: 'draft', end: null }], day('2026-01-01'), 180).stage).toBe('active');
    expect(stageOn([], day('2026-01-01'), 180).stage).toBe('active');
    expect(stageOn([ended('2026-03-31')], day('2026-03-31'), 180)).toEqual({ stage: 'active', lastDay: '2026-03-31', restrictedFrom: '2026-09-28' });
  });

  it('ends the day after the last day, and restricts the day after the operational window', () => {
    expect(stageOn([ended('2026-03-31')], day('2026-04-01'), 180).stage).toBe('ended');
    expect(stageOn([ended('2026-03-31')], day('2026-09-27'), 180).stage).toBe('ended');
    expect(stageOn([ended('2026-03-31')], day('2026-09-28'), 180)).toEqual({ stage: 'restricted', lastDay: '2026-03-31', restrictedFrom: '2026-09-28' });
    expect(stageOn([ended('2026-03-31')], day('2026-05-01'), 30).stage).toBe('restricted');
  });

  it('counts from the last of several relationships, and restricts a cancelled pre-hire at once', () => {
    expect(stageOn([ended('2020-01-31'), ended('2026-03-31')], day('2026-05-01'), 180)).toMatchObject({ stage: 'ended', lastDay: '2026-03-31' });
    expect(stageOn([ended('2020-01-31'), open], day('2026-05-01'), 180).stage).toBe('active');
    expect(stageOn([{ recordState: 'cancelled', end: null }], day('2026-05-01'), 180).stage).toBe('restricted');
    expect(stageOn([{ recordState: 'cancelled', end: null }, ended('2026-03-31')], day('2026-05-01'), 180).stage).toBe('ended');
  });

  it('says which activities are out of use at each stage', () => {
    expect(activitiesOutOfUse('active')).toEqual([]);
    expect(activitiesOutOfUse('ended')).toEqual(AT_END);
    expect(activitiesOutOfUse('restricted')).toEqual(expect.arrayContaining(['people.profile', 'people.personnel_record', 'people.identifiers', 'people.contact_address', 'people.dependants']));
  });

  it('keeps a relationship in use until its window has run', () => {
    expect(inUse(ended('2026-03-31'), day('2026-09-27'), 180)).toBe(true);
    expect(inUse(ended('2026-03-31'), day('2026-09-28'), 180)).toBe(false);
    expect(inUse({ recordState: 'cancelled', end: null }, day('2026-01-01'), 180)).toBe(false);
  });
});

describe('reactivation on rehire', () => {
  it('reactivates an ended or restricted record with a relationship in force or to start', () => {
    expect(reactivates('restricted', open, day('2027-01-01'))).toBe(true);
    expect(reactivates('ended', { recordState: 'draft', end: null }, day('2026-05-01'))).toBe(true);
    expect(reactivates('restricted', ended('2026-01-31'), day('2027-01-01'))).toBe(false);
    expect(reactivates('restricted', { recordState: 'cancelled', end: null }, day('2027-01-01'))).toBe(false);
    expect(reactivates('active', open, day('2027-01-01'))).toBe(false);
  });
});
