/**
 * The frames of the `people` area: registries a group or another area fills from its own client
 * file, so that the Person Record, the people list, the Movement form and People settings are never
 * edited by the groups and areas that contribute to them. The frames are imported alone: the area's
 * entry also evaluates the groups' contributions, which are Vue components.
 */
import { describe, expect, it } from 'vitest';
import {
  employmentSections, movementPanels, movementPanelsFor, movementSteps, peopleFilters, peopleSettingsSections, peopleWorklists, recordTabs, registerEmploymentSection,
  registerMovementPanel, registerMovementStep, registerPeopleFilter, registerPeopleSettingsSection, registerPeopleWorklist, registerRecordTab, registerTeamBlock,
  teamBlocks,
} from '../../app/areas/people/frames';
import { createFrameRegistry } from '../../app/areas/people/frames/registry';

const component = {};

describe('a frame registry', () => {
  it('orders contributions by order, then registration, those without an order last', () => {
    const frame = createFrameRegistry('test frame');
    frame.register({ id: 'b.late', labelKey: 'k' });
    frame.register({ id: 'a.second', labelKey: 'k', order: 20 });
    frame.register({ id: 'c.first', labelKey: 'k', order: 10 });
    frame.register({ id: 'd.later', labelKey: 'k' });
    expect(frame.list().map(item => item.id)).toEqual(['c.first', 'a.second', 'b.late', 'd.later']);
  });

  it('replaces a contribution registered again under its id, in place', () => {
    const frame = createFrameRegistry('test frame');
    frame.register({ id: 'a.one', labelKey: 'old' });
    frame.register({ id: 'b.two', labelKey: 'k' });
    frame.register({ id: 'a.one', labelKey: 'new' });
    expect(frame.list().map(item => [item.id, item.labelKey])).toEqual([['a.one', 'new'], ['b.two', 'k']]);
  });

  it('refuses an id that does not name its group', () => {
    const frame = createFrameRegistry('test frame');
    expect(() => frame.register({ id: 'employment', labelKey: 'k' })).toThrow(/test frame.*<group>\.<name>/);
  });
});

describe('the frames of the people area', () => {
  it('start empty and collect what groups register', () => {
    expect([recordTabs(), peopleWorklists(), peopleFilters(), movementSteps(), peopleSettingsSections(), employmentSections()].every(list => list.length === 0)).toBe(true);
    registerRecordTab({ id: 'test.tab', labelKey: 'k', order: 10, component });
    registerPeopleWorklist({ id: 'test.worklist', labelKey: 'k' });
    registerPeopleFilter({ id: 'test.filter', labelKey: 'k', component });
    registerMovementStep({ id: 'test.base-pay', labelKey: 'k', component });
    registerPeopleSettingsSection({ id: 'test.section', labelKey: 'k', component });
    registerEmploymentSection({ id: 'test.placement', labelKey: 'k', component });
    expect([recordTabs(), peopleWorklists(), peopleFilters(), movementSteps(), peopleSettingsSections(), employmentSections()].map(list => list.map(item => item.id))).toEqual([
      ['test.tab'], ['test.worklist'], ['test.filter'], ['test.base-pay'], ['test.section'], ['test.placement'],
    ]);
  });
});

describe('the Movement panel and My team block slots', () => {
  it('start empty: nothing is shipped into them', () => {
    expect(movementPanels()).toEqual([]);
    expect(teamBlocks()).toEqual([]);
    expect(movementPanelsFor('job_change')).toEqual([]);
  });

  it('show a Movement form panel for its Movement types only, in order', () => {
    registerMovementPanel({ id: 'career.readiness', labelKey: 'k', order: 20, appliesTo: ['job_change'], component });
    registerMovementPanel({ id: 'safety.exposure', labelKey: 'k', order: 10, appliesTo: ['job_change', 'transfer'], component });
    expect(movementPanelsFor('job_change').map(panel => panel.id)).toEqual(['safety.exposure', 'career.readiness']);
    expect(movementPanelsFor('transfer').map(panel => panel.id)).toEqual(['safety.exposure']);
    expect(movementPanelsFor('pay_change')).toEqual([]);
    expect(() => registerMovementPanel({ id: 'career.nowhere', labelKey: 'k', appliesTo: [], component })).toThrow(/Movement types/);
  });

  it('collect the blocks of My team, in order', () => {
    registerTeamBlock({ id: 'services.team-services', labelKey: 'k', order: 20, component });
    registerTeamBlock({ id: 'time-off.team-away', labelKey: 'k', order: 10, component });
    expect(teamBlocks().map(block => block.id)).toEqual(['time-off.team-away', 'services.team-services']);
    expect(() => registerTeamBlock({ id: 'block', labelKey: 'k', component })).toThrow(/My team blocks.*<group>\.<name>/);
  });
});
