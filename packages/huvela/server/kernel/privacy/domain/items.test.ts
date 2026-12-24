import { describe, expect, it } from 'vitest';
import { Id } from '../../ids';
import { LocalDate } from '../../time';
import { clockProblem, holdCoversItem, itemDue } from './items';

const date = LocalDate.parse;
const triggers = [{ field: 'expiresOn', afterDays: 90 }, { event: 'closed', afterDays: 730 }] as const;

describe('itemDue', () => {
  it('is never due while no trigger has a date', () => {
    expect(itemDue(triggers, {})).toBeNull();
  });

  it('counts the days after the one date known', () => {
    expect(itemDue(triggers, { expiresOn: date('2026-01-31') })).toBe('2026-05-01');
    expect(itemDue(triggers, { closed: date('2026-01-31') })).toBe('2028-01-31');
  });

  it('takes the earlier of two triggers', () => {
    expect(itemDue(triggers, { expiresOn: date('2026-01-31'), closed: date('2024-01-01') })).toBe('2025-12-31');
    expect(itemDue(triggers, { expiresOn: date('2026-01-31'), closed: date('2026-01-01') })).toBe('2026-05-01');
  });

  it('ignores a date no trigger names', () => {
    expect(itemDue(triggers, { publishedOn: date('2020-01-01') })).toBeNull();
  });
});

describe('clockProblem', () => {
  const clock = { key: 'intranet.first_opened', activity: 'intranet.read_confirmations', triggers };

  it('accepts a well-formed clock', () => {
    expect(clockProblem(clock)).toBeNull();
  });

  it('refuses a malformed key, another module, no trigger, a repeated name, negative or fractional days', () => {
    expect(clockProblem({ ...clock, key: 'intranet.firstOpened' })).toMatch(/snake_case/);
    expect(clockProblem({ ...clock, key: 'recognition.first_opened' })).toMatch(/another module/);
    expect(clockProblem({ ...clock, triggers: [] })).toMatch(/no trigger/);
    expect(clockProblem({ ...clock, triggers: [{ field: 'closed', afterDays: 1 }, { event: 'closed', afterDays: 2 }] })).toMatch(/twice/);
    expect(clockProblem({ ...clock, triggers: [{ field: 'expiresOn', afterDays: -1 }] })).toMatch(/-1 days/);
    expect(clockProblem({ ...clock, triggers: [{ field: 'expiresOn', afterDays: 1.5 }] })).toMatch(/1.5 days/);
    expect(clockProblem({ ...clock, triggers: [{ field: 'Expires', afterDays: 1 }] })).toMatch(/named/);
  });
});

describe('holdCoversItem', () => {
  const ana = Id.parse('0193b3f0-0000-7000-8000-000000000001');
  const bruno = Id.parse('0193b3f0-0000-7000-8000-000000000002');
  const entity = Id.parse('0193b3f0-0000-7000-8000-000000000003');
  const other = Id.parse('0193b3f0-0000-7000-8000-000000000004');
  const itemId = Id.parse('0193b3f0-0000-7000-8000-000000000005');
  const item = { activity: 'intranet.read_confirmations', legalEntityId: entity, personIds: [ana, bruno], item: { kind: 'intranet_read_request', id: itemId } };
  const none = { personId: null, legalEntityId: null, activity: null };

  it('covers by any of the item\'s Persons, its Legal Entity, its activity and the item itself', () => {
    expect(holdCoversItem(none, item)).toBe(true);
    expect(holdCoversItem({ ...none, personId: bruno }, item)).toBe(true);
    expect(holdCoversItem({ ...none, personId: other }, item)).toBe(false);
    expect(holdCoversItem({ ...none, legalEntityId: other }, item)).toBe(false);
    expect(holdCoversItem({ ...none, activity: 'intranet.posts' }, item)).toBe(false);
    expect(holdCoversItem({ ...none, instance: { kind: 'intranet_read_request', id: itemId } }, item)).toBe(true);
    expect(holdCoversItem({ ...none, instance: { kind: 'intranet_read_request', id: other } }, item)).toBe(false);
  });

  it('lets a hold on any Legal Entity cover an item of none, and a hold on a Person never cover an item about nobody', () => {
    expect(holdCoversItem({ ...none, legalEntityId: other }, { ...item, legalEntityId: null })).toBe(true);
    expect(holdCoversItem({ ...none, personId: ana }, { ...item, personIds: [] })).toBe(false);
  });
});
