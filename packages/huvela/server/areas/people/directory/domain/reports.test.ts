import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { type ReportMemberInput, assembleReports } from './reports';

const id = (name: string) => name as Id;

/** `manager` is a relationship name; `ghost` makes the member a restricted person. */
function member(name: string, manager: string | null, extra: { ghost?: boolean; dotted?: string[]; unit?: string } = {}): ReportMemberInput {
  return {
    relationshipId: id(`r-${name}`),
    alias: `restricted-${name}`,
    person: extra.ghost
      ? null
      : { kind: 'person', personId: id(`p-${name}`), relationshipId: id(`r-${name}`), name, initials: name.slice(0, 2).toUpperCase(), jobTitle: `Job of ${name}`, badge: null },
    unitName: extra.unit ?? 'Unit',
    managerId: manager === null ? null : id(`r-${manager}`),
    dottedLineManagerIds: (extra.dotted ?? []).map(item => id(`r-${item}`)),
  };
}

/**
 * ceo → (ana, bia, hidden); ana → (caio, dani); bia → (edu); hidden is restricted → (fabi); caio → (gui).
 * Zoe has no manager in the listing either.
 */
const members: ReportMemberInput[] = [
  member('ceo', null),
  member('ana', 'ceo'),
  member('bia', 'ceo'),
  member('hidden', 'ceo', { ghost: true }),
  member('caio', 'ana'),
  member('dani', 'ana', { dotted: ['bia', 'hidden'] }),
  member('edu', 'bia'),
  member('fabi', 'hidden'),
  member('gui', 'caio'),
  member('zoe', null),
];

const names = (window: ReturnType<typeof assembleReports>) => window.nodes.map(node => (node.slot.kind === 'person' ? node.slot.name : '(restricted)'));

describe('the people view of the org chart', () => {
  it('shows every top and the levels below them, parents before children', () => {
    const window = assembleReports({ members, focusId: null, depth: 1, dottedLines: false });
    expect(names(window)).toEqual(['ceo', 'ana', 'bia', '(restricted)', 'fabi', 'zoe']);
    expect(window.nodes.map(node => node.level)).toEqual([0, 1, 1, 1, 2, 0]);
    expect(window.focusId).toBeNull();
    expect(window.dottedLines).toBeNull();
  });

  it('counts every direct report, shown or not, so the client can draw "+n"', () => {
    const window = assembleReports({ members, focusId: null, depth: 1, dottedLines: false });
    const ana = window.nodes.find(node => node.slot.kind === 'person' && node.slot.name === 'ana')!;
    expect(ana.childCount).toBe(2);
    expect(window.nodes.filter(node => node.parentId === ana.id)).toEqual([]);
  });

  it('keeps the tree intact around a restricted person without saying who they are, and spends no level on them', () => {
    const window = assembleReports({ members, focusId: null, depth: 1, dottedLines: false });
    const ghost = window.nodes.find(node => node.slot.kind === 'restricted')!;
    expect(ghost).toMatchObject({ id: 'restricted-hidden', parentId: 'r-ceo', unitName: null, slot: { kind: 'restricted' } });
    expect(window.nodes.find(node => node.id === 'r-fabi')).toMatchObject({ parentId: 'restricted-hidden' });
    expect(JSON.stringify(window)).not.toContain('r-hidden');
    expect(JSON.stringify(window)).not.toContain('p-hidden');
  });

  it('never leaves the reports of a ghost behind it, whatever the depth', () => {
    const window = assembleReports({ members, focusId: null, depth: 1, dottedLines: false });
    const ghost = window.nodes.find(node => node.slot.kind === 'restricted')!;
    expect(ghost.childCount).toBe(1);
    expect(window.nodes.filter(node => node.parentId === ghost.id)).toHaveLength(1);
  });

  it('centres on a person: the chain of managers above, one link each, and their reports below', () => {
    const window = assembleReports({ members, focusId: id('r-caio'), depth: 1, dottedLines: false });
    expect(names(window)).toEqual(['ceo', 'ana', 'caio', 'gui']);
    expect(window.nodes.map(node => [node.id, node.parentId, node.level])).toEqual([
      ['r-ceo', null, 0], ['r-ana', 'r-ceo', 1], ['r-caio', 'r-ana', 2], ['r-gui', 'r-caio', 3],
    ]);
    expect(window.focusId).toBe('r-caio');
    // The chain's other reports are not drawn, but they are counted.
    expect(window.nodes.find(node => node.id === 'r-ana')!.childCount).toBe(2);
  });

  it('unfolds as many levels below the focus as asked', () => {
    const window = assembleReports({ members, focusId: id('r-ana'), depth: 2, dottedLines: false });
    expect(names(window)).toEqual(['ceo', 'ana', 'caio', 'gui', 'dani']);
  });

  it('never centres on a restricted person, nor on one that is not listed', () => {
    const ghostFocus = assembleReports({ members, focusId: id('r-hidden'), depth: 1, dottedLines: false });
    expect(ghostFocus.focusId).toBeNull();
    expect(names(ghostFocus)).toEqual(['ceo', 'ana', 'bia', '(restricted)', 'fabi', 'zoe']);
    expect(assembleReports({ members, focusId: id('r-nobody'), depth: 1, dottedLines: false }).focusId).toBeNull();
  });

  it('returns dotted lines between visible people of the window only when asked, never to or from a restricted person', () => {
    const window = assembleReports({ members, focusId: id('r-ana'), depth: 1, dottedLines: true });
    expect(window.dottedLines!.map(edge => [edge.from.name, edge.to.name])).toEqual([['dani', 'bia']]);
    expect(JSON.stringify(window.dottedLines)).not.toContain('hidden');
  });

  it('draws a loop of managers once instead of looping forever', () => {
    const loop = [member('ula', 'vic'), member('vic', 'ula'), member('wes', 'ula')];
    const window = assembleReports({ members: loop, focusId: null, depth: 3, dottedLines: false });
    expect(window.nodes.map(node => node.id).sort()).toEqual(['r-ula', 'r-vic', 'r-wes']);
    expect(assembleReports({ members: loop, focusId: id('r-wes'), depth: 3, dottedLines: false }).nodes.length).toBeGreaterThan(0);
  });

  it('treats a manager outside the listing as no manager', () => {
    const window = assembleReports({ members: [member('ines', 'outsider')], focusId: null, depth: 1, dottedLines: false });
    expect(window.nodes).toMatchObject([{ id: 'r-ines', parentId: null, level: 0 }]);
  });
});
