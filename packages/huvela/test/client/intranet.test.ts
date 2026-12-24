/**
 * The intranet's pure client logic: appending feed pages without repeating a card, the names a
 * screen shows (the Company Space, a byline under a Visibility Restriction), and the
 * `datetime-local` round trip of the editor.
 */
import { describe, expect, it } from 'vitest';
import { appendPage } from '../../app/areas/intranet/feed/types';
import { bylineName, spaceName } from '../../app/areas/intranet/publications/labels';
import { instantFromLocal, localFromInstant } from '../../app/areas/intranet/publications/dates';
import type { PublicationCard } from '../../app/areas/intranet/publications/types';

const t = (key: string) => `[${key}]`;
const card = (id: string) => ({ id }) as PublicationCard;

describe('the intranet screens', () => {
  it('appends a later page, dropping cards already shown', () => {
    expect(appendPage([card('a'), card('b')], [card('b'), card('c')]).map(item => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('names the Company Space by its translated name and a hidden author as a colleague', () => {
    expect(spaceName({ name: 'Company Space', builtIn: true }, t)).toBe('[huvela.intranet.spaces.company_name]');
    expect(spaceName({ name: 'Fábrica Manaus', builtIn: false }, t)).toBe('Fábrica Manaus');
    expect(bylineName({ personId: 'p', name: null, standing: 'restricted' }, t)).toBe('[huvela.intranet.publications.byline.colleague]');
    expect(bylineName({ personId: 'p', name: 'R. T.', standing: 'former' }, t)).toBe('R. T.');
    expect(bylineName(null, t)).toBeNull();
  });

  it('reads and writes a datetime-local value as an instant', () => {
    expect(instantFromLocal('')).toBeNull();
    expect(instantFromLocal('not a date')).toBeNull();
    const instant = instantFromLocal('2026-11-20T09:30')!;
    expect(localFromInstant(instant)).toBe('2026-11-20T09:30');
    expect(localFromInstant(null)).toBe('');
  });
});
