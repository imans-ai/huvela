/**
 * Every column of the schema that holds a Person id is covered by a merge's re-pointing: some
 * registration of the people port's registry either moves it to the survivor or keeps it on the
 * absorbed Person on purpose (immutable evidence, Timelines). A Person-id column is one named
 * `person_id`, `*_person_id` or `person_ids`, or one with a foreign key to `people_person`.
 *
 * The areas built after the people spec that store Person ids without a re-pointing part yet are
 * listed below by table prefix, so their new tables do not fail this test; a column of any other
 * module fails until that module registers a part, and an entry goes once its owner does.
 */
import { getTableName, is } from 'drizzle-orm';
import { PgTable, getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { compose } from '../../../server/composition';
import * as schema from '../../../server/db/schema';
import { peoplePerson } from '../../../server/areas/people/identity/persons/schema';
import { mergeRepoints } from '../../../server/kernel/people-port';

/**
 * Areas outside the people spec that have no re-pointing part yet, by the prefix of their tables
 * (ADR 0013): every Person-id column of theirs is a gap until the owner registers one. A new area
 * that stores Person ids adds its line here or, better, its re-pointing part.
 */
const AREAS_WITHOUT_REPOINTING: Readonly<Record<string, string>> = {
  assessments: 'assessments: no re-pointing part yet',
  compensation: 'compensation: no re-pointing part yet',
  competencies: 'competencies: no re-pointing part yet',
  goals: 'goals: no re-pointing part yet',
  journeys: 'journeys: no re-pointing part yet',
  obligations: 'obligations: no re-pointing part yet',
  pay: 'pay: no re-pointing part yet',
  payroll: 'payroll: no re-pointing part yet',
  performance: 'performance: no re-pointing part yet',
  recruiting: 'recruiting: no re-pointing part yet',
  time_off: 'time-off: no re-pointing part yet',
  timeclock: 'timeclock: no re-pointing part yet',
  worktime: 'worktime: no re-pointing part yet',
};

/** Single columns of areas that re-point some of theirs and not yet these, by owner. */
const KNOWN_GAPS: Readonly<Record<string, string>> = {
  'intranet_announcement_open.person_id': 'intranet announcements: no re-pointing part yet',
  'intranet_attestation.person_id': 'intranet announcements: no re-pointing part yet',
  'intranet_attestation_session.attester_person_id': 'intranet announcements: no re-pointing part yet',
  'intranet_read_confirmation_request.person_id': 'intranet announcements: no re-pointing part yet',
};

/** The area a column's table belongs to, when that area has no re-pointing part yet. */
function areaWithoutRepointing(column: string): string | undefined {
  return Object.keys(AREAS_WITHOUT_REPOINTING).find(prefix => column.startsWith(`${prefix}_`));
}

const isGap = (column: string) => column in KNOWN_GAPS || areaWithoutRepointing(column) !== undefined;

const PERSON_COLUMN = /^(?:person_id|person_ids|[a-z0-9_]+_person_id)$/;

function personColumns(): string[] {
  const found = new Set<string>();
  for (const table of Object.values(schema).filter((value): value is PgTable => is(value, PgTable))) {
    const config = getTableConfig(table);
    const name = getTableName(table);
    for (const column of config.columns) if (PERSON_COLUMN.test(column.name)) found.add(`${name}.${column.name}`);
    for (const key of config.foreignKeys) {
      const reference = key.reference();
      if (reference.foreignTable !== peoplePerson) continue;
      for (const column of reference.columns) if (column.name !== 'organization_id') found.add(`${name}.${column.name}`);
    }
  }
  return [...found].sort();
}

function coveredColumns(): Set<string> {
  const covered = new Set<string>();
  for (const registration of mergeRepoints()) {
    for (const column of [...(registration.moves ?? []), ...(registration.keeps ?? [])]) covered.add(`${getTableName(column.table)}.${column.name}`);
  }
  return covered;
}

describe('the merge re-pointing registry', () => {
  it('covers every column that holds a Person id', () => {
    compose();
    const covered = coveredColumns();
    const uncovered = personColumns().filter(column => !covered.has(column) && !isGap(column));
    expect(uncovered).toEqual([]);
  });

  it('lists no gap that is covered or gone', () => {
    compose();
    const covered = coveredColumns();
    const columns = personColumns();
    expect(Object.keys(KNOWN_GAPS).filter(column => covered.has(column) || !columns.includes(column))).toEqual([]);
    const stillOpen = new Set(columns.filter(column => !covered.has(column)).map(areaWithoutRepointing));
    expect(Object.keys(AREAS_WITHOUT_REPOINTING).filter(prefix => !stillOpen.has(prefix))).toEqual([]);
  });
});
