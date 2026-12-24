/**
 * The Growth pages' frame: sections registered per lens are drawn in order, and registering the
 * same id again replaces the section.
 */
import { describe, expect, it } from 'vitest';
import { defineComponent } from 'vue';
import { growthSections, registerGrowthSection } from '../../app/areas/performance/meetings/growth';

const section = (name: string) => defineComponent({ name, render: () => null });

describe('the Growth sections', () => {
  it('lists the sections of one lens in order, and replaces a section registered again', () => {
    registerGrowthSection({ lens: 'me', id: 'test.later', order: 50, component: section('Later') });
    registerGrowthSection({ lens: 'me', id: 'test.first', order: 5, component: section('First') });
    registerGrowthSection({ lens: 'team', id: 'test.team', order: 1, component: section('Team') });
    registerGrowthSection({ lens: 'me', id: 'test.later', order: 40, component: section('Replaced') });
    const me = growthSections('me').filter(entry => entry.id.startsWith('test.'));
    expect(me.map(entry => [entry.id, entry.order])).toEqual([['test.first', 5], ['test.later', 40]]);
    expect(growthSections('team').map(entry => entry.id)).toContain('test.team');
    expect(growthSections('team').map(entry => entry.id)).not.toContain('test.first');
  });
});
