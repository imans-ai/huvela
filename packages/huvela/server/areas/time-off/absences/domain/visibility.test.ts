import { describe, expect, it } from 'vitest';
import { effectiveVisibility } from '../../types/domain/visibility';
import { overlayLabel, shownFields } from './visibility';

describe('the visibility of a type per viewer', () => {
  it('forces "dates only" for the health categories, whatever the type chose', () => {
    expect(effectiveVisibility('sickness', 'category')).toBe('dates_only');
    expect(effectiveVisibility('work_accident', 'category')).toBe('dates_only');
    expect(effectiveVisibility('vacation', 'category')).toBe('category');
    expect(effectiveVisibility('vacation', 'dates_only')).toBe('dates_only');
  });

  it('keeps the type for a reader of time only when the type shows its category', () => {
    expect(shownFields({ code: 'br.vacation', category: 'vacation', managerVisibility: 'category' })).toEqual({ shownTypeCode: 'br.vacation', shownCategory: 'vacation' });
    expect(shownFields({ code: 'br.bereavement', category: 'bereavement', managerVisibility: 'dates_only' })).toEqual({ shownTypeCode: null, shownCategory: null });
    expect(shownFields({ code: 'br.sickness', category: 'sickness', managerVisibility: 'category' })).toEqual({ shownTypeCode: null, shownCategory: null });
  });

  it('lets the overlay say the category only to a viewer of time off', () => {
    expect(overlayLabel({ readsTimeOff: true }, 'vacation')).toBe('vacation');
    expect(overlayLabel({ readsTimeOff: false }, 'vacation')).toBeNull();
    expect(overlayLabel({ readsTimeOff: true }, null)).toBeNull();
  });
});
