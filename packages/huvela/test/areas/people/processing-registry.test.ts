/**
 * The retention rules of the `people` area's Processing Registry declarations against the table of
 * expected rules below, in one place. Each declaration of the `people`
 * area and the `import` kernel's staged rows is listed with the row of the table it follows; a
 * declaration added without a row here fails. The periods are defaults awaiting specialist
 * validation; not legal advice.
 */
import { describe, expect, it } from 'vitest';
import { privacyDeclarations } from '../../../server/composition';
import { AFTER_WINDOW_PER_ENTITY, AFTER_WINDOW_PERSON, AT_END } from '../../../server/areas/people/identity/lifecycle/domain/stages';
import { readDataset } from '../../../server/kernel/country/ports';
import { LocalDate } from '../../../server/kernel/time';
import { brRetentionMinima } from '../../../server/packs/br/privacy';

/** The rows of the session's table, by the retention each one sets. */
const WITH_THE_PERSONNEL_RECORD = 'labour.records';

/** Every declaration covered here, with the row of the table it follows and its retention rule. */
const EXPECTED: Readonly<Record<string, { readonly row: string; readonly retention: string }>> = {
  'people.personnel_record': { row: 'Personnel record', retention: WITH_THE_PERSONNEL_RECORD },
  'people.management': { row: 'Personnel record', retention: WITH_THE_PERSONNEL_RECORD },
  'people.movement_authorities': { row: 'Personnel record', retention: WITH_THE_PERSONNEL_RECORD },
  'people.movement_batches': { row: 'Personnel record', retention: WITH_THE_PERSONNEL_RECORD },
  'people.reorganizations': { row: 'Personnel record', retention: WITH_THE_PERSONNEL_RECORD },
  'people.classification_review': { row: 'Personnel record', retention: WITH_THE_PERSONNEL_RECORD },
  'people.external_party': { row: 'Personnel record', retention: WITH_THE_PERSONNEL_RECORD },
  'people.requirement_exemptions': { row: 'Personnel record', retention: WITH_THE_PERSONNEL_RECORD },
  'people.document_rules': { row: 'Personnel record', retention: WITH_THE_PERSONNEL_RECORD },
  'people.merges': { row: 'Personnel record', retention: WITH_THE_PERSONNEL_RECORD },
  'people.civil_identity': { row: 'Civil identity, identifiers, contact, address, immigration', retention: WITH_THE_PERSONNEL_RECORD },
  'people.identifiers': { row: 'Civil identity, identifiers, contact, address, immigration', retention: WITH_THE_PERSONNEL_RECORD },
  'people.contact_address': { row: 'Civil identity, identifiers, contact, address, immigration', retention: WITH_THE_PERSONNEL_RECORD },
  'people.profile': { row: 'Directory publication and profile', retention: 'people.profile' },
  // What the directory group stores is the Visibility Restriction, the record of a safety decision;
  // publication itself ends at the last day with nothing stored for it.
  'people.directory_publication': { row: 'Directory publication and profile', retention: WITH_THE_PERSONNEL_RECORD },
  'people.emergency_contacts': { row: 'Emergency contacts', retention: 'people.emergency_contacts' },
  // The longest of its Designations, which are themselves kept with the personnel record.
  'people.dependants': { row: 'Dependants and Designations', retention: WITH_THE_PERSONNEL_RECORD },
  'people.statutory_declarations': { row: 'Statutory Declarations and Quota Eligibility', retention: WITH_THE_PERSONNEL_RECORD },
  'people.quota_eligibility': { row: 'Statutory Declarations and Quota Eligibility', retention: WITH_THE_PERSONNEL_RECORD },
  'people.self_identification': { row: 'Voluntary Self-identification', retention: 'people.self_identification' },
  'people.change_requests': { row: 'Change requests and their payloads', retention: WITH_THE_PERSONNEL_RECORD },
  'import.staged_rows': { row: 'Import files and staged rows', retention: 'import.after_run_30_days' },
  // Composition Releases are kept under their own rule.
  'people.composition_releases': { row: 'Composition releases', retention: 'people.composition_releases' },
  'people.workforce_statistics': { row: 'Workforce statistics', retention: WITH_THE_PERSONNEL_RECORD },
};

/** The rules shorter than the personnel record, in whole months under `br`. */
const SHORTER = { 'people.profile': 3, 'people.emergency_contacts': 3, 'people.self_identification': 1 } as const;

const ofThisSpec = privacyDeclarations
  .filter(entry => entry.module === 'people' || entry.declaration.activity === 'import.staged_rows')
  .map(entry => entry.declaration);

describe('the people area\'s Processing Registry', () => {
  it('lists every declaration of the area under a row of the table, with that row\'s retention', () => {
    expect(ofThisSpec.map(declaration => declaration.activity).sort()).toEqual(Object.keys(EXPECTED).sort());
    for (const declaration of ofThisSpec) expect(declaration.retention, declaration.activity).toBe(EXPECTED[declaration.activity]?.retention);
  });

  it('declares no personal data in the org area but who recorded each version of the structure', () => {
    const org = privacyDeclarations.filter(entry => entry.module === 'org').map(entry => entry.declaration);
    for (const declaration of org) expect(declaration.dataClasses.filter(dataClass => dataClass !== 'directory'), declaration.activity).toEqual([]);
  });

  it('gives the rules the session ends early their default under br, with no legal minimum, awaiting validation', () => {
    const read = readDataset(brRetentionMinima, LocalDate.parse('2026-11-16'));
    expect(read.status).toBe('found');
    if (read.status !== 'found') return;
    for (const [rule, months] of Object.entries(SHORTER)) {
      expect(read.content[rule], rule).toMatchObject({ months: 0, defaultMonths: months, awaitingValidation: true });
    }
    expect(read.content[WITH_THE_PERSONNEL_RECORD]).toMatchObject({ months: 60 });
  });

  it('moves every declared activity of the area at one of the transitions after the end', () => {
    const moved = new Set<string>([...AT_END, ...AFTER_WINDOW_PER_ENTITY, ...AFTER_WINDOW_PERSON]);
    const personal = ofThisSpec.filter(declaration => declaration.activity.startsWith('people.') && declaration.dataClasses.length > 0);
    // Rules of the Organization (document rules), the parties of external work, the bookkeeping of
    // Movements and the aggregates of releases are not one Person's record: they follow their own.
    const ownCourse = new Set(['people.document_rules', 'people.external_party', 'people.movement_authorities', 'people.movement_batches', 'people.reorganizations', 'people.management', 'people.requirement_exemptions', 'people.composition_releases']);
    // The Spine follows the personnel record's restriction and disposal; it does not have a separate lifecycle transition.
    const statistics = personal.find(declaration => declaration.activity === 'people.workforce_statistics');
    expect(statistics).toMatchObject({ countsInOpenTierStatistics: true, retention: WITH_THE_PERSONNEL_RECORD, erase: expect.any(Function) });
    expect(personal.filter(declaration => declaration !== statistics && !moved.has(declaration.activity) && !ownCourse.has(declaration.activity)).map(declaration => declaration.activity)).toEqual([]);
    for (const activity of AT_END) expect(Object.hasOwn(SHORTER, activity), activity).toBe(true);
  });
});
