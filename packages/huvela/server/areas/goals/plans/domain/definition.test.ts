import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { checkDefinition } from './definition';

const day = (text: string) => LocalDate.parse(text);
const CYCLE = { startsOn: day('2026-10-01'), endsOn: day('2026-12-31') };
let ids = 0;
const newId = () => `id-${(ids += 1)}`;

const rulesOf = (result: ReturnType<typeof checkDefinition>) => result.problems.map(item => `${item.path.join('.')}:${item.rule}`);

describe('a goal\'s definition', () => {
  it('takes the cycle\'s dates and an equal weight by default, and a goal with no Key Result', () => {
    const result = checkDefinition({ title: '  Melhorar a integração  ' }, CYCLE, newId);
    expect(result.definition).toMatchObject({ title: 'Melhorar a integração', ambition: 'committed', startsOn: '2026-10-01', dueOn: '2026-12-31', keyResults: [] });
  });

  it('refuses a target against the direction, equal to the start, or a value that is not a decimal', () => {
    const result = checkDefinition({
      title: 'Reduzir refugo',
      keyResults: [
        { title: 'Refugo', kind: 'percentage', direction: 'decrease', startValue: '4', targetValue: '8' },
        { title: 'Vendas', kind: 'number', direction: 'increase', startValue: '10', targetValue: '10' },
        { title: 'Receita', kind: 'currency', direction: 'increase', startValue: 'mil', targetValue: '2000', currency: 'brl' },
      ],
    }, CYCLE, newId);
    expect(rulesOf(result)).toEqual(['keyResults.0.targetValue:target_against_direction', 'keyResults.1.targetValue:target_equals_start', 'keyResults.2.startValue:decimal']);
  });

  it('asks a maintain line for its bound, limits and cadence, and a milestone line for its milestones', () => {
    const result = checkDefinition({
      title: 'Inspeções em dia',
      keyResults: [
        { title: 'Inspeções', kind: 'percentage', direction: 'maintain', bound: 'within', lowerValue: '99', upperValue: '95' },
        { title: 'Plano', kind: 'milestone', milestones: [] },
      ],
    }, CYCLE, newId);
    expect(rulesOf(result)).toEqual(['keyResults.0.observationCadence:observation_cadence', 'keyResults.0.upperValue:limits_reversed', 'keyResults.1.milestones:milestone_count']);
    const fixed = checkDefinition({
      title: 'Inspeções em dia',
      keyResults: [
        { title: 'Inspeções', kind: 'percentage', direction: 'maintain', bound: 'at_least', lowerValue: '95', observationCadence: 'weekly' },
        { title: 'Plano', kind: 'milestone', milestones: [{ title: 'Desenho' }, { title: 'Piloto', weight: '2' }] },
      ],
    }, CYCLE, newId);
    expect(fixed.problems).toEqual([]);
    expect(fixed.definition!.keyResults[1]!.milestones.map(item => item.weight)).toEqual(['1', '2']);
  });

  it('refuses an Indicator source on a binary Key Result, and dates outside the cycle', () => {
    const result = checkDefinition({
      title: 'Receita',
      startsOn: day('2026-09-01'),
      keyResults: [{ title: 'Receita', kind: 'binary', source: 'indicator' }],
    }, CYCLE, newId);
    expect(rulesOf(result)).toEqual(['startsOn:goal_outside_cycle', 'keyResults.0.source:source_not_available']);
  });
});
