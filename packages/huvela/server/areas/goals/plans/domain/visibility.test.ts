/**
 * Visibility per reader, level and owner kind (ADR 0114: "the predicate is tested as a table of
 * role, level, owner kind and lens"). The lens of a read only narrows which goals it asks about;
 * what each reader sees of a goal it asks about is this table.
 */
import { describe, expect, it } from 'vitest';
import type { OwnerKind, Visibility } from './model';
import { type GoalReader, type GoalView, colleagueProjection, mayChangeVisibility, viewFor } from './visibility';

type Row = readonly [GoalReader, Visibility, OwnerKind, GoalView];

const TABLE: readonly Row[] = [
  // A person goal.
  ['owner', 'restricted', 'relationship', 'full'],
  ['chain', 'restricted', 'relationship', 'full'],
  ['involved', 'restricted', 'relationship', 'full'],
  ['steward', 'restricted', 'relationship', 'full'],
  ['colleague', 'restricted', 'relationship', 'none'],
  ['unit_member', 'restricted', 'relationship', 'none'],
  ['named_viewer', 'restricted', 'relationship', 'none'],
  ['colleague', 'organization', 'relationship', 'colleague'],
  ['unit_member', 'organization', 'relationship', 'none'],
  ['owner', 'organization', 'relationship', 'full'],
  ['owner', 'confidential', 'relationship', 'full'],
  ['chain', 'confidential', 'relationship', 'full'],
  ['named_viewer', 'confidential', 'relationship', 'full'],
  ['confidential_holder', 'confidential', 'relationship', 'full'],
  ['steward', 'confidential', 'relationship', 'none'],
  ['colleague', 'confidential', 'relationship', 'none'],
  // A unit goal.
  ['colleague', 'organization', 'org_unit', 'full'],
  ['colleague', 'restricted', 'org_unit', 'none'],
  ['unit_member', 'restricted', 'org_unit', 'full'],
  ['accountable', 'restricted', 'org_unit', 'full'],
  ['chain', 'restricted', 'org_unit', 'full'],
  ['involved', 'restricted', 'org_unit', 'full'],
  ['steward', 'restricted', 'org_unit', 'full'],
  ['unit_member', 'confidential', 'org_unit', 'none'],
  ['steward', 'confidential', 'org_unit', 'none'],
  ['accountable', 'confidential', 'org_unit', 'full'],
  ['named_viewer', 'confidential', 'org_unit', 'full'],
  // An Organization goal.
  ['colleague', 'organization', 'organization', 'full'],
  ['colleague', 'restricted', 'organization', 'none'],
  ['steward', 'restricted', 'organization', 'full'],
  ['confidential_holder', 'confidential', 'organization', 'full'],
  ['colleague', 'confidential', 'organization', 'none'],
];

describe('what a reader sees of a goal', () => {
  it.each(TABLE)('%s, %s, owned by %s: %s', (reader, visibility, ownerKind, view) => {
    expect(viewFor({ ownerKind, visibility, readers: [reader] })).toBe(view);
  });

  it('gives a viewer the widest view of the relations they stand in', () => {
    expect(viewFor({ ownerKind: 'relationship', visibility: 'organization', readers: ['colleague', 'involved'] })).toBe('full');
    expect(viewFor({ ownerKind: 'relationship', visibility: 'restricted', readers: [] })).toBe('none');
  });

  it('shows colleagues progress and status until closing, and then the definition alone', () => {
    expect(colleagueProjection('planning')).toBe('progress');
    expect(colleagueProjection('execution')).toBe('progress');
    expect(colleagueProjection('closing')).toBe('definition');
    expect(colleagueProjection('closed')).toBe('definition');
  });
});

describe('who changes a goal\'s visibility', () => {
  it('lets the owner of a person goal widen it, and anyone who edits it narrow it', () => {
    const person = { ownerKind: 'relationship' as const, holdsConfidential: false };
    expect(mayChangeVisibility({ ...person, from: 'restricted', to: 'organization', as: 'owner' })).toBe(true);
    expect(mayChangeVisibility({ ...person, from: 'restricted', to: 'organization', as: 'manager' })).toBe(false);
    expect(mayChangeVisibility({ ...person, from: 'restricted', to: 'organization', as: 'steward' })).toBe(false);
    expect(mayChangeVisibility({ ...person, from: 'organization', to: 'restricted', as: 'owner' })).toBe(true);
    expect(mayChangeVisibility({ ...person, from: 'organization', to: 'restricted', as: 'manager' })).toBe(true);
  });

  it('makes a goal confidential only by the manager, the Accountable or a Steward holding the capability', () => {
    expect(mayChangeVisibility({ ownerKind: 'relationship', from: 'restricted', to: 'confidential', as: 'owner', holdsConfidential: false })).toBe(false);
    expect(mayChangeVisibility({ ownerKind: 'relationship', from: 'restricted', to: 'confidential', as: 'manager', holdsConfidential: false })).toBe(true);
    expect(mayChangeVisibility({ ownerKind: 'org_unit', from: 'restricted', to: 'confidential', as: 'steward', holdsConfidential: false })).toBe(false);
    expect(mayChangeVisibility({ ownerKind: 'org_unit', from: 'restricted', to: 'confidential', as: 'steward', holdsConfidential: true })).toBe(true);
    expect(mayChangeVisibility({ ownerKind: 'org_unit', from: 'organization', to: 'restricted', as: 'unit_head', holdsConfidential: false })).toBe(true);
  });
});
