/**
 * The `br` and `generic` packs' `people.separationClass` implementations: the Brazilian pack
 * classes every motive of eSocial Tabela 19 and the motive its starter termination reasons stand
 * for, on the last day worked; a motive not in force that day, or a reason without a motive,
 * answers nothing and leaves the Modality to decide; the generic pack maps nothing.
 */
import { describe, expect, it } from 'vitest';
import { SEPARATION_CLASSES } from '../../../server/areas/people/ports';
import { LocalDate } from '../../../server/kernel/time';
import { brPeopleSeparationClass } from '../../../server/packs/br/people';
import { brTerminationMotives } from '../../../server/packs/br/people/datasets/termination-motives';
import { MOTIVE_CLASSES } from '../../../server/packs/br/people/domain/separation';
import { genericPeopleSeparationClass } from '../../../server/packs/generic/people';

const day = (text: string) => LocalDate.parse(text);
const br = brPeopleSeparationClass.implementation;

describe('the br Separation Class of a termination', () => {
  it('classes every motive of Tabela 19, with a class of the closed list', () => {
    const codes = new Set(brTerminationMotives.dataset.versions.flatMap(version => version.content.rows.map(row => row.code)));
    expect([...codes].filter(code => !(code in MOTIVE_CLASSES))).toEqual([]);
    for (const value of Object.values(MOTIVE_CLASSES)) expect(SEPARATION_CLASSES).toContain(value);
  });

  it('reads the motive the starter reasons stand for', () => {
    const classOf = (reasonCode: string) => br.classify({ reasonCode, lastDay: day('2026-06-30') });
    expect(classOf('resignation')).toEqual({ motive: '07', separationClass: 'voluntary' });
    expect(classOf('dismissal_without_cause')).toEqual({ motive: '02', separationClass: 'involuntary' });
    expect(classOf('dismissal_for_cause')).toEqual({ motive: '01', separationClass: 'involuntary' });
    expect(classOf('mutual_agreement')).toEqual({ motive: '33', separationClass: 'mutual' });
    expect(classOf('end_of_term')).toEqual({ motive: '06', separationClass: 'end_of_term' });
    expect(classOf('retirement')).toEqual({ motive: '38', separationClass: 'retirement' });
    expect(classOf('death')).toEqual({ motive: '10', separationClass: 'death' });
    expect(classOf('group_transfer')).toEqual({ motive: '11', separationClass: 'other' });
  });

  it('prefers the motive the termination records, and answers nothing for a motive not in force or a reason it cannot place', () => {
    expect(br.classify({ reasonCode: 'resignation', motive: '04', lastDay: day('2026-06-30') })).toEqual({ motive: '04', separationClass: 'voluntary' });
    // Motive 14 ended on 2024-01-21 (replaced by 47).
    expect(br.classify({ reasonCode: null, motive: '14', lastDay: day('2023-12-01') })).toEqual({ motive: '14', separationClass: 'involuntary' });
    expect(br.classify({ reasonCode: null, motive: '14', lastDay: day('2025-03-01') })).toBeNull();
    // The agreement of art. 484-A exists from 2017-11-11.
    expect(br.classify({ reasonCode: 'mutual_agreement', lastDay: day('2016-05-01') })).toBeNull();
    expect(br.classify({ reasonCode: 'restructuring', lastDay: day('2026-06-30') })).toBeNull();
    expect(br.classify({ reasonCode: null, lastDay: day('2026-06-30') })).toBeNull();
  });
});

describe('the generic Separation Class', () => {
  it('maps nothing, so the Modality decides', () => {
    expect(genericPeopleSeparationClass.implementation.classify({ reasonCode: 'resignation', lastDay: day('2026-06-30') })).toBeNull();
    expect(genericPeopleSeparationClass.coverage.level).toBe('partial');
  });
});
