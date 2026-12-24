/**
 * The `br` and `generic` packs' time-off parts through their port implementations: the statutory
 * types read from the dataset with its pin, the segments and treatment per type, and what a
 * collision does. Every copy key they hand to a screen has text in the three locales.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { SegmentPlanInput, TreatedType } from '../../../server/areas/time-off/ports';
import { LocalDate } from '../../../server/kernel/time';
import { br } from '../../../server/packs/br/pack';
import { brAbsenceCollisions, brAbsenceTreatment, brAbsenceTypes } from '../../../server/packs/br/time-off';
import { genericAbsenceCollisions, genericAbsenceTreatment, genericAbsenceTypes } from '../../../server/packs/generic/time-off';

const d = (text: string) => LocalDate.parse(text);
const ON = d('2026-11-14');

const types = brAbsenceTypes.implementation;
const treatment = brAbsenceTreatment.implementation;
const collisions = brAbsenceCollisions.implementation;

const statutory = (code: string, category: TreatedType['category']): TreatedType => ({ code, source: 'pack', category, unit: 'calendar_days', effects: null });
const plan = (type: TreatedType, from: string, to: string | null, extra: Partial<SegmentPlanInput> = {}): SegmentPlanInput => ({
  type, startsOn: d(from), endsOn: to === null ? null : d(to), partialDay: false, employerPaidDaysUsed: 0, ...extra,
});

describe('br time-off.types', () => {
  it('ships the statutory types with the dataset pin, a health type as dates only', () => {
    const reading = types.packTypes(ON);
    expect(reading.status).toBe('found');
    if (reading.status !== 'found') return;
    expect(reading.pin).toMatchObject({ key: 'time-off.absence-types', pack: 'br' });
    expect(reading.incomplete).not.toBeNull();
    const sickness = reading.types.find(type => type.code === 'br.sickness');
    expect(sickness).toMatchObject({ category: 'sickness', managerVisibility: 'dates_only', openEnd: true, effects: null });
    expect(reading.types.find(type => type.code === 'br.vacation')).toMatchObject({ officialCode: '15', managerVisibility: 'category' });
    expect(new Set(reading.types.map(type => type.code)).size).toBe(reading.types.length);
  });

  it('refuses an Organization type of a health category and a fraction outside (0, 1)', () => {
    expect(types.validateEffects({ pay: 'paid', paidFraction: null, countsAsService: true }, 'sickness').map(issue => issue.field)).toEqual(['pay']);
    expect(types.validateEffects({ pay: 'fraction', paidFraction: '1.5', countsAsService: true }, 'other').map(issue => issue.field)).toEqual(['paidFraction']);
    expect(types.validateEffects({ pay: 'fraction', paidFraction: '0.5', countsAsService: true }, 'other')).toEqual([]);
  });
});

describe('br time-off.treatment', () => {
  it('splits a sickness into the employer\'s fifteen days and the benefit pending', () => {
    const segments = treatment.segments(plan(statutory('br.sickness', 'sickness'), '2026-11-01', '2026-11-30'));
    expect(segments.map(segment => [segment.kind, segment.startsOn, segment.endsOn])).toEqual([
      ['employer_paid', '2026-11-01', '2026-11-15'],
      ['benefit_pending', '2026-11-16', '2026-11-30'],
    ]);
    expect(segments[0]!.treatment).toMatchObject({ contractEffect: 'interruption', payer: 'employer', status: 'final', pack: 'br', release: br.release });
    expect(segments[1]!.treatment).toMatchObject({ contractEffect: 'suspension', payer: 'pending', status: 'provisional' });
  });

  it('counts the employer days a linked spell used, and keeps a short sickness in one segment', () => {
    const linked = treatment.segments(plan(statutory('br.sickness', 'sickness'), '2026-11-01', '2026-11-30', { employerPaidDaysUsed: 10 }));
    expect(linked.map(segment => [segment.kind, segment.endsOn])).toEqual([['employer_paid', '2026-11-05'], ['benefit_pending', '2026-11-30']]);
    const used = treatment.segments(plan(statutory('br.sickness', 'sickness'), '2026-11-01', '2026-11-30', { employerPaidDaysUsed: 15 }));
    expect(used.map(segment => segment.kind)).toEqual(['benefit_pending']);
    const short = treatment.segments(plan(statutory('br.sickness', 'sickness'), '2026-11-01', '2026-11-03'));
    expect(short.map(segment => segment.kind)).toEqual(['employer_paid']);
    const open = treatment.segments(plan(statutory('br.sickness', 'sickness'), '2026-11-01', null));
    expect(open.map(segment => [segment.kind, segment.endsOn])).toEqual([['employer_paid', '2026-11-15'], ['benefit_pending', null]]);
  });

  it('keeps the deposits due and the service time of an accident leave', () => {
    const [, pending] = treatment.segments(plan(statutory('br.work_accident', 'work_accident'), '2026-11-01', '2026-12-31'));
    expect(pending!.treatment).toMatchObject({ serviceTimeCounts: true, depositsDue: true, payer: 'pending' });
  });

  it('answers one segment per other statutory type, and reviews what it does not know', () => {
    expect(treatment.segments(plan(statutory('br.vacation', 'vacation'), '2026-12-01', '2026-12-30'))).toEqual([
      expect.objectContaining({ kind: 'main', treatment: expect.objectContaining({ contractEffect: 'interruption', payer: 'employer', legalSource: 'CLT, arts. 129 e 130' }) }),
    ]);
    expect(treatment.segments(plan(statutory('br.maternity', 'parental'), '2026-12-01', '2027-03-30'))[0]!.treatment.payer).toBe('employer_reimbursed');
    expect(treatment.segments(plan(statutory('br.unpaid_leave', 'unpaid'), '2026-12-01', '2026-12-30'))[0]!.treatment).toMatchObject({ contractEffect: 'suspension', payer: 'none' });
    expect(treatment.segments(plan(statutory('br.unknown', 'other'), '2026-12-01', '2026-12-02'))[0]!.treatment).toMatchObject({ status: 'provisional', payer: 'pending', serviceTimeCounts: 'needs_review' });
  });

  it('treats an Organization type by its declared effects', () => {
    const own: TreatedType = { code: 'blood_drive', source: 'organization', category: 'other', unit: 'calendar_days', effects: { pay: 'unpaid', paidFraction: null, countsAsService: false } };
    expect(treatment.segments(plan(own, '2026-12-01', '2026-12-01'))[0]!.treatment).toMatchObject({ contractEffect: 'suspension', payer: 'none', serviceTimeCounts: false, legalSource: null });
  });
});

describe('br time-off.collisions', () => {
  const running = { typeCode: 'br.vacation', category: 'vacation' as const, startsOn: d('2026-12-01'), endsOn: d('2026-12-30') };

  it('ends a vacation for a birth, keeps a sickness during vacation as a record, and refuses the rest', () => {
    expect(collisions.resolveCollision(running, { typeCode: 'br.maternity', category: 'parental', startsOn: d('2026-12-10'), endsOn: d('2027-04-08') }).outcome).toBe('interrupt_return');
    expect(collisions.resolveCollision(running, { typeCode: 'br.sickness', category: 'sickness', startsOn: d('2026-12-10'), endsOn: d('2026-12-12') }).outcome).toBe('evidence_only');
    expect(collisions.resolveCollision(running, { typeCode: 'br.unpaid_leave', category: 'unpaid', startsOn: d('2026-12-10'), endsOn: d('2026-12-12') }).outcome).toBe('refuse');
  });
});

describe('generic time-off', () => {
  it('offers starter types with declared effects and no statutory claim', () => {
    const reading = genericAbsenceTypes.implementation.packTypes(ON);
    expect(reading).toMatchObject({ status: 'found', pin: null });
    if (reading.status !== 'found') return;
    expect(reading.types.every(type => type.legalSource === null && type.officialCode === null && type.effects !== null)).toBe(true);
  });

  it('treats by the declared effects, and refuses every collision', () => {
    const unpaid: TreatedType = { code: 'generic.unpaid_leave', source: 'pack', category: 'unpaid', unit: 'calendar_days', effects: { pay: 'unpaid', paidFraction: null, countsAsService: false } };
    expect(genericAbsenceTreatment.implementation.segments(plan(unpaid, '2026-12-01', '2026-12-05'))[0]!.treatment).toMatchObject({ payer: 'none', contractEffect: 'suspension', status: 'final' });
    expect(genericAbsenceCollisions.implementation.resolveCollision(
      { typeCode: 'generic.annual_leave', category: 'vacation', startsOn: d('2026-12-01'), endsOn: d('2026-12-10') },
      { typeCode: 'generic.sickness', category: 'sickness', startsOn: d('2026-12-05'), endsOn: d('2026-12-06') },
    ).outcome).toBe('refuse');
  });
});

describe('the copy of the time-off pack parts', () => {
  function copy(locale: string): Record<string, unknown> {
    const folder = fileURLToPath(new URL(`../../../i18n/locales/${locale}/`, import.meta.url));
    const tree: Record<string, unknown> = {};
    const merge = (into: Record<string, unknown>, from: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(from)) {
        const held = into[key];
        if (value && typeof value === 'object' && held && typeof held === 'object') merge(held as Record<string, unknown>, value as Record<string, unknown>);
        else into[key] = value;
      }
    };
    for (const file of readdirSync(folder).filter(name => name.endsWith('.json'))) merge(tree, JSON.parse(readFileSync(`${folder}${file}`, 'utf8')) as Record<string, unknown>);
    return tree;
  }
  const lookup = (tree: Record<string, unknown>, key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), tree);

  it('has text in every locale for every type, treatment basis and collision reason', () => {
    const keys = new Set<string>();
    for (const reading of [types.packTypes(ON), genericAbsenceTypes.implementation.packTypes(ON)]) {
      if (reading.status === 'found') for (const type of reading.types) keys.add(type.labelKey);
    }
    const reading = types.packTypes(ON);
    const kinds: TreatedType[] = [statutory('br.unknown', 'other'), ...(reading.status === 'found' ? reading.types.map(type => statutory(type.code, type.category)) : [])];
    for (const kind of kinds) for (const segment of treatment.segments(plan(kind, '2026-11-01', '2026-12-31'))) keys.add(segment.treatment.basisKey);
    keys.add(genericAbsenceTreatment.implementation.segments(plan({ ...statutory('generic.other', 'other'), effects: null }, '2026-11-01', '2026-11-02'))[0]!.treatment.basisKey);
    keys.add(collisions.resolveCollision({ typeCode: 'br.vacation', category: 'vacation', startsOn: ON, endsOn: ON }, { typeCode: 'br.maternity', category: 'parental', startsOn: ON, endsOn: ON }).reasonKey);
    keys.add(collisions.resolveCollision({ typeCode: 'br.vacation', category: 'vacation', startsOn: ON, endsOn: ON }, { typeCode: 'br.sickness', category: 'sickness', startsOn: ON, endsOn: ON }).reasonKey);
    keys.add(collisions.resolveCollision({ typeCode: 'br.vacation', category: 'vacation', startsOn: ON, endsOn: ON }, { typeCode: 'br.unpaid_leave', category: 'unpaid', startsOn: ON, endsOn: ON }).reasonKey);
    for (const part of [brAbsenceTypes, brAbsenceTreatment, brAbsenceCollisions, genericAbsenceTypes, genericAbsenceTreatment]) for (const note of part.coverage.notes) keys.add(note);
    for (const locale of ['pt-br', 'en', 'es']) {
      const tree = copy(locale);
      expect([...keys].filter(key => typeof lookup(tree, key) !== 'string'), locale).toEqual([]);
    }
  });
});
