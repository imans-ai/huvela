/**
 * Golden cases of the `br` pack's leave rules: every case of `packs/br/time-off/cases/leaves.ts`
 * runs through the pack's implementations of `time-off.leaves`, `time-off.reporting` and
 * `time-off.protection`, cites a dataset version the pack ships and names only needs-validation
 * entries the pack lists. The leave datasets match their hashes, and the sickness split agrees with
 * the absence core's treatment while no benefit is decided, so recording a sickness writes no
 * correction.
 */
import { describe, expect, it } from 'vitest';
import { contentHash, readDataset } from '../../../server/kernel/country/ports';
import { LocalDate } from '../../../server/kernel/time';
import { BR_NEEDS_VALIDATION } from '../../../server/packs/br';
import { brAbsenceTreatment, brAbsenceTypesDataset, brLeaves, brProtection, brReporting } from '../../../server/packs/br/time-off';
import { LEAVE_GOLDEN_CASES } from '../../../server/packs/br/time-off/cases/leaves';
import { brLeaveDatasets } from '../../../server/packs/br/time-off/datasets/leaves';

const leaves = brLeaves.implementation;
const reporting = brReporting.implementation;
const protection = brProtection.implementation;

/** A stretch as a case names it: a kind, or the fields it checks. */
const stretchOf = (stretch: { kind: string; startsOn: string; endsOn: string | null; treatment: Record<string, unknown> }, expected: unknown) =>
  (typeof expected === 'string'
    ? stretch.kind
    : { kind: stretch.kind, startsOn: stretch.startsOn, endsOn: stretch.endsOn, ...stretch.treatment });

const issueOf = (issue: { code: string; level: string }, expected: unknown) => (typeof expected === 'string' ? issue.code : { code: issue.code, level: issue.level });

/** What the port answers for a case, shaped like its `expected`. */
function answer(port: string, input: never, expected: Record<string, unknown> | unknown[]): unknown {
  if (port === 'sicknessSplit' || port === 'parentalPlan') {
    const found = (port === 'sicknessSplit' ? leaves.sicknessSplit(input) : leaves.parentalPlan(input)) as unknown as Record<string, unknown> & {
      stretches: { kind: string; startsOn: string; endsOn: string | null; treatment: Record<string, unknown> }[];
      issues: { code: string; level: string }[];
    };
    const want = expected as { stretches?: unknown[]; issues?: unknown[] };
    return {
      ...found,
      stretches: found.stretches.map((stretch, index) => stretchOf(stretch, want.stretches?.[index])),
      issues: found.issues.map((issue, index) => issueOf(issue, want.issues?.[index] ?? want.issues?.[0])),
    };
  }
  if (port === 'employerPaidDaysUsed') {
    const { spells, startsOn } = input as { spells: { startsOn: LocalDate; endsOn: LocalDate }[]; startsOn: LocalDate };
    return leaves.employerPaidDaysUsed(spells, startsOn);
  }
  if (port === 'returnExamRequired') return (input as unknown as { category: string; startsOn: LocalDate; endsOn: LocalDate }[]).map(item => leaves.returnExamRequired(item));
  if (port === 'windowCap') {
    const { typeCode, on } = input as { typeCode: string; on: LocalDate };
    return leaves.windowCap(typeCode, on);
  }
  if (port === 'protectionFacts') return protection.protectionFacts(input);
  return reporting.reportableLeaves(input);
}

describe('golden cases of the br leave rules', () => {
  const versions = new Map<string, Set<string>>();
  for (const statutory of [...brLeaveDatasets, brAbsenceTypesDataset]) {
    versions.set(statutory.dataset.key, new Set(statutory.dataset.versions.map(version => version.version)));
  }
  const listed = new Set(BR_NEEDS_VALIDATION.map(entry => entry.id));

  for (const item of LEAVE_GOLDEN_CASES) {
    it(`${item.name} (${item.law})`, () => {
      expect(versions.get(item.dataset.key), item.dataset.key).toBeDefined();
      expect([...versions.get(item.dataset.key)!]).toContain(item.dataset.version);
      for (const id of item.needsValidation) expect(listed, id).toContain(id);
      const expected = item.expected as Record<string, unknown> | unknown[];
      const found = answer(item.port, item.input as never, expected);
      if (Array.isArray(expected)) {
        expect(found).toHaveLength(expected.length);
        expected.forEach((want, index) => expect((found as unknown[])[index]).toMatchObject(want as object));
      }
      else if (typeof expected === 'object' && expected !== null) {
        expect(found).toMatchObject(expected);
      }
      else {
        expect(found).toEqual(expected);
      }
    });
  }
});

describe('the leave datasets', () => {
  it('match their hashes and cite a legal source for every parental value', () => {
    for (const statutory of brLeaveDatasets) {
      for (const version of statutory.dataset.versions) expect(version.hash, `${statutory.dataset.key} ${version.version}`).toBe(contentHash(version.content));
    }
    const parental = brLeaveDatasets.find(statutory => statutory.dataset.key === 'time-off.parental-durations')!;
    for (const version of parental.dataset.versions) {
      const content = version.content as { citations: Record<string, string> };
      expect(Object.keys(content.citations).sort()).toEqual([
        'maternity.adoptionDays', 'maternity.birthDays', 'maternity.extensionDays', 'maternity.hospitalisationThresholdDays', 'maternity.miscarriageDays',
        'maternity.startWindowBeforeBirthDays', 'maternity.stillbirthDays', 'maternity.zikaExtensionDays', 'paternity.days', 'paternity.extensionDays', 'paternity.zikaDays',
      ]);
      for (const citation of Object.values(content.citations)) expect(citation).toMatch(/CLT|Lei |ADCT|ADI /);
      expect(version.incomplete).toBe('huvela.pack.br.time_off.leaves.datasets.parental_durations_incomplete');
    }
  });

  it('read the paternity days by the date of the birth through the transition', () => {
    const parental = brLeaveDatasets.find(statutory => statutory.dataset.key === 'time-off.parental-durations')!;
    const days = (on: string) => {
      const found = readDataset(parental, LocalDate.parse(on));
      return found.status === 'found' ? (found.content as { paternity: { days: number } }).paternity.days : null;
    };
    expect([days('2026-12-31'), days('2027-01-01'), days('2028-06-01'), days('2029-06-01'), days('2025-12-31')]).toEqual([5, 10, 15, 20, null]);
  });
});

describe('the sickness split and the absence core', () => {
  it('agree while no benefit is decided, so the leave rules correct nothing after a record', () => {
    for (const [startsOn, endsOn, used] of [['2026-10-01', '2026-10-31', 0], ['2026-10-01', '2026-10-10', 0], ['2026-11-01', '2026-11-20', 10], ['2026-11-01', null, 0]] as const) {
      const input = { startsOn: LocalDate.parse(startsOn), endsOn: endsOn === null ? null : LocalDate.parse(endsOn), employerPaidDaysUsed: used };
      const core = brAbsenceTreatment.implementation.segments({
        type: { code: 'br.sickness', source: 'pack', category: 'sickness', unit: 'calendar_days', effects: null },
        partialDay: false,
        ...input,
      });
      const split = leaves.sicknessSplit({ category: 'sickness', benefit: null, ...input });
      expect(split.stretches).toEqual(core);
    }
  });
});
