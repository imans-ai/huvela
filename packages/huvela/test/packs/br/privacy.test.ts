/**
 * The retention rules in the packs' `privacy.retention-minima`: the `br` dataset's
 * version 2026.2 keeps every rule of 2026.1 and adds agenda, assets, payroll and obligations,
 * version 2026.3 keeps 2026.2 and adds the medical certificates of time off; 2026.4 keeps 2026.3
 * and adds the people rules that end early. The privacy kernel resolves each through the Processing
 * Registry, and under the `generic` pack none resolves, so those records are retained. Periods
 * await specialist validation.
 */
import type { PermissionCode } from '@imans/app-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { contentHash, readDataset } from '../../../server/kernel/country/ports';
import { type Declaration, processingRegistry, registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { brRetentionMinima } from '../../../server/packs/br/privacy';
import { createTestContext } from '../../support';

const day = LocalDate.parse;
const PERMISSIONS: readonly PermissionCode[] = ['huvela.privacy.view'];

/** The rules 2026.2 adds, with their minimum in months under `br`. */
const ADDED = {
  'payroll.records': 120,
  'obligations.records': 120,
  'agenda.records': 60,
  'assets.custody': 60,
  'assets.work_access': 24,
} as const;

/** Left out of 2026.2 and added by 2026.3: five years after the absence. */
const CERTIFICATES = 'time-off.certificates';

const declarationFor = (retention: string): Declaration => ({
  activity: `fixture-retention.${retention.replace(/[.-]/g, '_')}`,
  purposeKey: 'huvela.fixture.retention',
  dataClasses: ['employment'],
  tables: [],
  legalBasis: 'legal_obligation',
  retention,
});

const declarations = [...Object.keys(ADDED), CERTIFICATES].map(declarationFor);

let unregister: () => void = () => undefined;

beforeAll(() => {
  unregister = registerProcessingDeclarations(declarations.map(declaration => ({ module: 'fixture-retention', declaration })));
});

afterAll(() => unregister());

describe('the br retention minima, versions 2026.2 and 2026.3', () => {
  const versions = brRetentionMinima.dataset.versions;
  const first = versions.find(version => version.version === '2026.1')!;
  const second = versions.find(version => version.version === '2026.2')!;
  const third = versions.find(version => version.version === '2026.3')!;

  it('validates, matches its hash, and leaves 2026.1 as published', () => {
    expect(first.hash).toBe('sha256:11da186280433bec88c6ba63c2c39f0ebfad8eb4157335d68179b80d13133dff');
    expect(second.hash).toBe(contentHash(second.content));
    expect(second).toMatchObject({ validFrom: day('2000-01-01'), validTo: null });
    for (const [rule, entry] of Object.entries(first.content)) expect(second.content[rule]).toEqual(entry);
  });

  it('is followed by 2026.3, which keeps every rule, and each later version keeps them over the whole history it covers', () => {
    expect(second.hash).toBe('sha256:46ea41562f49466e90540aff90cb101360f2131262c0f7bc500d61502d42c26c');
    expect(third.hash).toBe(contentHash(third.content));
    for (const [rule, entry] of Object.entries(second.content)) expect(third.content[rule]).toEqual(entry);
    const latest = versions.at(-1)!;
    expect(latest.hash).toBe(contentHash(latest.content));
    for (const [rule, entry] of Object.entries(third.content)) expect(latest.content[rule]).toEqual(entry);
    for (const on of ['2005-06-30', '2026-11-14', '2027-12-31']) {
      expect(readDataset(brRetentionMinima, day(on))).toMatchObject({ status: 'found', pin: { version: latest.version, hash: latest.hash } });
    }
  });

  it('lists every rule 2026.2 adds, each citing its source and awaiting validation, and not the certificates', () => {
    for (const [rule, months] of Object.entries(ADDED)) {
      expect(second.content[rule]).toMatchObject({ months, awaitingValidation: true });
      expect(second.content[rule]?.source).toMatch(/\S/);
      expect(second.content[rule]?.countedFrom).toMatch(/\S/);
      expect(second.content[rule]?.note).toMatch(/\S/);
    }
    for (const entry of Object.values(second.content)) expect(entry.awaitingValidation).toBe(true);
    expect(Object.hasOwn(second.content, CERTIFICATES)).toBe(false);
  });

  it('2026.3 counts the certificates from the end of the absence, awaiting validation', () => {
    expect(third.content[CERTIFICATES]).toMatchObject({ months: 60, awaitingValidation: true, countedFrom: expect.stringMatching(/absence/) });
    expect(third.content[CERTIFICATES]?.note).toMatch(/\S/);
  });
});

describe('the Processing Registry with the rules 2026.2 adds', () => {
  it('resolves each rule under br and none under generic', async () => {
    const t = await createTestContext({ permissions: PERMISSIONS });
    const root = fictionalCnpjRoot('retention-test:wave-1');
    const brazil = await createLegalEntity(t.ctx, {
      country: 'BR', taxId: cnpjOf(root, 1), legalName: 'Beta Guarda Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
    });
    const portugal = await createLegalEntity(t.ctx, {
      country: 'PT', taxId: '510000999', legalName: 'Beta Europa, Lda.', currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon'),
    });
    const registry = await processingRegistry(t.ctx, {});
    const minimumOf = (retention: string, legalEntityId: string) => registry.activities
      .find(item => item.activity === declarationFor(retention).activity)
      ?.legalEntities.find(item => item.legalEntityId === legalEntityId)
      ?.legalMinimum;

    for (const [rule, months] of Object.entries(ADDED)) {
      expect(minimumOf(rule, brazil.id)).toMatchObject({ months, awaitingValidation: true });
      expect(minimumOf(rule, portugal.id)).toBeNull();
    }
    expect(minimumOf(CERTIFICATES, brazil.id)).toMatchObject({ months: 60, awaitingValidation: true });
    expect(minimumOf(CERTIFICATES, portugal.id)).toBeNull();
  });
});
