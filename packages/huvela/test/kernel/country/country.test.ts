/**
 * The `country` kernel module through its entry point: the pack serving a country, capabilities
 * derived from registrations, Statutory Datasets with their pins, identifiers, and the queries
 * of the Country packs page and of the capability flags. Packs and ports declared here stand for
 * those later modules will register.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import capabilitiesRoute from '../../../server/api/huvela/ui/country/capabilities.get';
import packsRoute from '../../../server/api/huvela/ui/country/packs.get';
import { compose } from '../../../server/composition';
import { story } from '../../../server/demo/story';
import {
  capability, countryCapabilities, countryPacks, dataset, definePort, identifierKinds, identifierPort, packFor, portFor,
  registerCountriesInUse, registerDataset, registerPortImplementation, validateIdentifier,
} from '../../../server/kernel/country';
import { contentHash, defineCountryPack, defineStatutoryDataset, implementPort } from '../../../server/kernel/country/ports';
import { HuvelaError } from '../../../server/kernel/errors';
import { LocalDate } from '../../../server/kernel/time';
import { br } from '../../../server/packs/br';
import { generic } from '../../../server/packs/generic';
import { createTestContext, describeAccessCases } from '../../support';

const day = (text: string) => LocalDate.parse(text);
const BRAZIL = { country: 'BR' };
const PORTUGAL = { country: 'PT' };

// The packs are registered at boot; test contexts compose too, but some tests here need none.
beforeAll(() => compose());

const undo: (() => void)[] = [];
afterEach(() => {
  for (const step of undo.splice(0).reverse()) step();
});

/** A statutory port only `br` implements, from 2026, as a later module would declare and register it. */
const minimumWagePort = definePort<{ monthly(): string }>({ name: 'payroll.minimumWage', statutory: true, labelKey: 'huvela.country.ports.identifiers' });
function registerMinimumWage() {
  undo.push(registerPortImplementation(implementPort(br, minimumWagePort, { monthly: () => '1630.00' }, { from: '2026-01-01' })));
}

const table2025 = { monthly: '1518.00' };
const table2026 = { monthly: '1630.00' };
const minimumWageTable = defineStatutoryDataset(br, {
  key: 'payroll.minimum-wage',
  labelKey: 'huvela.country.ports.identifiers',
  versions: [
    {
      version: '2025.1', validFrom: '2025-01-01', validTo: '2025-12-31', publishedAt: '2024-12-30', coverageUntil: '2025-12-31',
      sources: [{ title: 'Fictional decree for the test' }], hash: contentHash(table2025), content: table2025,
    },
    {
      version: '2026.1', validFrom: '2026-01-01', validTo: null, publishedAt: '2025-12-29', coverageUntil: '2026-12-31',
      sources: [{ title: 'Fictional decree for the test' }], hash: contentHash(table2026), content: table2026,
    },
  ],
});

describe('the pack serving a country', () => {
  it('is the country\'s own pack, or generic for a country without one', () => {
    expect(packFor(BRAZIL)).toBe(br);
    expect(packFor({ country: 'br' })).toBe(br);
    expect(packFor(PORTUGAL)).toBe(generic);
    expect(packFor({ country: 'JP' })).toBe(generic);
  });

  it('refuses something that is not a country code', () => {
    expect(() => packFor({ country: 'Brazil' })).toThrow(expect.objectContaining({ code: 'invalid_input' }));
  });

  it('refuses a second pack for a country already served', () => {
    const rival = defineCountryPack({ code: 'br-rival', countries: ['BR'], release: '1', labelKey: 'huvela.pack.br.name' });
    expect(() => registerPortImplementation(implementPort(rival, identifierPort, { kinds: [], validate: () => ({ valid: false, kind: '', reason: 'format' }) })))
      .toThrow(/BR is served by both br and br-rival/);
    expect(packFor(BRAZIL)).toBe(br);
  });
});

describe('the capability of a port on a date', () => {
  it('comes from what each pack registered, with its notes', () => {
    expect(capability(BRAZIL, identifierPort, day('2026-11-14'))).toEqual({
      level: 'supported', notes: ['huvela.pack.br.notes.cno_layout_only'], from: null, until: null,
    });
    expect(capability(PORTUGAL, identifierPort, day('2026-11-14'))).toMatchObject({ level: 'partial', notes: ['huvela.country.notes.generic_identifiers'] });
  });

  it('is unsupported for a port nobody registered', () => {
    const unregistered = definePort<object>({ name: 'example.unregistered', statutory: false, labelKey: 'huvela.country.ports.identifiers' });
    expect(capability(BRAZIL, unregistered, day('2026-11-14'))).toEqual({ level: 'unsupported', notes: [], from: null, until: null });
  });

  it('is unsupported in generic for anything statutory, which generic cannot even implement', () => {
    registerMinimumWage();
    expect(capability(BRAZIL, minimumWagePort, day('2026-03-01')).level).toBe('supported');
    expect(capability(BRAZIL, minimumWagePort, day('2025-12-31')).level).toBe('unsupported');
    expect(capability(PORTUGAL, minimumWagePort, day('2026-03-01')).level).toBe('unsupported');
    expect(() => implementPort(generic, minimumWagePort, { monthly: () => '0' })).toThrow(/generic pack implements no statutory port/);
  });

  it('gives the implementation in force, or a typed unsupported naming the port and the pack', () => {
    registerMinimumWage();
    expect(portFor(BRAZIL, minimumWagePort, day('2026-03-01')).monthly()).toBe('1630.00');
    let refused: unknown;
    try {
      portFor(PORTUGAL, minimumWagePort, day('2026-03-01'));
    }
    catch (error) {
      refused = error;
    }
    expect(HuvelaError.is(refused, 'unsupported')).toBe(true);
    expect((refused as HuvelaError).params).toMatchObject({ port: 'payroll.minimumWage', pack: 'generic' });
  });
});

describe('a Statutory Dataset on the date of the fact', () => {
  it('comes with its pin: pack, release, key, version and content hash', () => {
    undo.push(registerDataset(minimumWageTable));
    expect(dataset(BRAZIL, 'payroll.minimum-wage', day('2025-12-31'))).toMatchObject({
      status: 'found',
      content: table2025,
      pin: { pack: 'br', release: br.release, key: 'payroll.minimum-wage', version: '2025.1', hash: contentHash(table2025) },
    });
    expect(dataset(BRAZIL, 'payroll.minimum-wage', day('2026-01-01'))).toMatchObject({ status: 'found', pin: { version: '2026.1' } });
  });

  it('stops beyond coverage with the coverage date and the release, and is unsupported where no pack ships it', () => {
    undo.push(registerDataset(minimumWageTable));
    expect(dataset(BRAZIL, 'payroll.minimum-wage', day('2027-01-01'))).toEqual({
      status: 'stale_dataset', key: 'payroll.minimum-wage', pack: 'br', release: br.release, coverageUntil: '2026-12-31',
    });
    expect(dataset(PORTUGAL, 'payroll.minimum-wage', day('2026-01-01'))).toEqual({
      status: 'unsupported', key: 'payroll.minimum-wage', pack: 'generic', reason: 'no_dataset',
    });
  });
});

describe('identifiers', () => {
  it('validates by the country\'s rules: Brazilian check digits, opaque text elsewhere', () => {
    expect(validateIdentifier(BRAZIL, 'cnpj', '12.ABC.345/01DE-35')).toMatchObject({ valid: true, value: '12ABC34501DE35' });
    expect(validateIdentifier(BRAZIL, 'cnpj', '12.ABC.345/01DE-36')).toEqual({ valid: false, kind: 'cnpj', reason: 'check_digits' });
    expect(validateIdentifier(BRAZIL, 'tax_id', 'anything')).toEqual({ valid: false, kind: 'tax_id', reason: 'unknown_kind' });
    expect(validateIdentifier(PORTUGAL, 'tax_id', ' 540402168 ')).toEqual({ valid: true, kind: 'tax_id', value: '540402168', formatted: '540402168', checkDigits: false });
    expect(validateIdentifier(PORTUGAL, 'tax_id', '   ')).toMatchObject({ valid: false, reason: 'format' });
  });

  it('lists the kinds that fit a use', () => {
    expect(identifierKinds(BRAZIL, 'establishment').map(kind => kind.code)).toEqual(['cnpj', 'caepf', 'cno']);
    expect(identifierKinds(BRAZIL, 'person').map(kind => kind.code)).toEqual(['cpf']);
    expect(identifierKinds(PORTUGAL).map(kind => kind.code)).toEqual(['tax_id']);
  });

  it('accepts every number of the demo story\'s generator', () => {
    const holders = [...story.legalEntities, ...story.externalParties];
    const identifiers = [
      ...holders.map(holder => ({ country: holder.country, ...holder.taxId })),
      ...story.establishments.map(establishment => ({ country: establishment.address.country, ...establishment.taxId })),
      ...story.persons.flatMap(person => person.identifiers.map(id => ({ country: id.scheme === 'nif' ? 'PT' : 'BR', ...id }))),
    ];
    const brazilian = identifiers.filter(id => id.scheme !== 'nif');
    expect(brazilian.some(id => id.scheme === 'cnpj' && /[A-Z]/.test(id.value))).toBe(true);
    expect(brazilian.some(id => id.scheme === 'cpf')).toBe(true);
    for (const id of brazilian) expect(validateIdentifier({ country: id.country }, id.scheme, id.value), `${id.scheme} ${id.value}`).toMatchObject({ valid: true, value: id.value });
    for (const id of identifiers.filter(item => item.scheme === 'nif')) expect(validateIdentifier(PORTUGAL, 'tax_id', id.value).valid).toBe(true);
  });
});

describe('the Country packs query', () => {
  it('lists br then generic, with the countries each serves, the capability map and the datasets', async () => {
    const t = await createTestContext();
    undo.push(registerDataset(minimumWageTable), registerCountriesInUse('test', async () => ['PT', 'br']));
    registerMinimumWage();
    const view = await countryPacks(t.ctx, { on: day('2026-11-14') });
    expect(view.on).toBe('2026-11-14');
    expect(view.packs.map(pack => pack.code)).toEqual(['br', 'generic']);
    const [brazil, rest] = view.packs;
    expect(brazil).toMatchObject({ release: br.release, countries: ['BR'], servesOtherCountries: false, countriesInUse: ['BR'] });
    expect(rest).toMatchObject({ countries: [], servesOtherCountries: true, countriesInUse: ['PT'] });
    // Other modules (calendar, catalog) ship their own datasets in both packs; this test looks at one by key.
    expect(rest!.datasets.map(item => item.key)).toContain('calendar.day-kinds');
    // Other modules declare ports of their own (`people.identity`); this test looks at two by name.
    expect(brazil!.capabilities.filter(row => ['country.identifiers', 'payroll.minimumWage'].includes(row.port))).toEqual([
      { port: 'country.identifiers', labelKey: 'huvela.country.ports.identifiers', statutory: false, level: 'supported', notes: ['huvela.pack.br.notes.cno_layout_only'], from: null, until: null },
      { port: 'payroll.minimumWage', labelKey: 'huvela.country.ports.identifiers', statutory: true, level: 'supported', notes: [], from: '2026-01-01', until: null },
    ]);
    expect(rest!.capabilities.filter(row => ['country.identifiers', 'payroll.minimumWage'].includes(row.port)).map(row => [row.port, row.level]))
      .toEqual([['country.identifiers', 'partial'], ['payroll.minimumWage', 'unsupported']]);
    // Other modules ship datasets of their own (the rules module's `rules.examples`); this one is the test's.
    expect(brazil!.datasets.filter(item => item.key === 'payroll.minimum-wage')).toEqual([{
      key: 'payroll.minimum-wage',
      labelKey: 'huvela.country.ports.identifiers',
      coverageUntil: '2026-12-31',
      status: 'current',
      currentVersion: '2026.1',
      versions: [
        { version: '2025.1', validFrom: '2025-01-01', validTo: '2025-12-31', publishedAt: '2024-12-30', coverageUntil: '2025-12-31', incomplete: null, hash: contentHash(table2025) },
        { version: '2026.1', validFrom: '2026-01-01', validTo: null, publishedAt: '2025-12-29', coverageUntil: '2026-12-31', incomplete: null, hash: contentHash(table2026) },
      ],
    }]);
    expect((await countryPacks(t.ctx, { on: day('2027-02-01') })).packs[0]!.datasets.find(item => item.key === 'payroll.minimum-wage')).toMatchObject({ status: 'stale', currentVersion: null });
  });

  it('defaults to today on the injected clock and knows no country in use until a source says', async () => {
    const t = await createTestContext();
    const view = await countryPacks(t.ctx, {});
    expect(view.on).toBe(t.clock.now().slice(0, 10));
    expect(view.packs.flatMap(pack => pack.countriesInUse)).toEqual([]);
  });
});

describe('the capability flags of one country', () => {
  it('name the pack and the level of every port', async () => {
    const t = await createTestContext();
    const view = await countryCapabilities(t.ctx, { country: 'pt', on: day('2026-11-14') });
    expect(view).toMatchObject({ country: 'PT', pack: { code: 'generic' } });
    expect(view.capabilities.find(row => row.port === 'country.identifiers')).toMatchObject({ level: 'partial' });
  });
});

describe('the screens routes', () => {
  it('GET /api/huvela/ui/country/packs answers the page', async () => {
    const t = await createTestContext({ permissions: ['huvela.country.view'] });
    const response = await t.request(packsRoute, { query: { on: '2026-11-14' } });
    expect(response).toMatchObject({ status: 200, body: { on: '2026-11-14', packs: [{ code: 'br' }, { code: 'generic' }] } });
    expect((await t.request(packsRoute, { query: { on: '2026-02-30' } })).status).toBe(400);
  });

  it('GET /api/huvela/ui/country/capabilities answers one country, and refuses a bad code', async () => {
    const t = await createTestContext({ permissions: ['huvela.self.use'] });
    expect(await t.request(capabilitiesRoute, { query: { country: 'BR' } })).toMatchObject({ status: 200, body: { pack: { code: 'br' } } });
    expect((await t.request(capabilitiesRoute, { query: { country: 'Brasil' } })).status).toBe(400);
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/country/packs',
  route: packsRoute,
  arrange: async () => ({}),
  // The packs are the release's, the same for every Organization; the countries in use are not.
  anotherOrganization: (response) => {
    expect(response.status).toBe(200);
  },
});
