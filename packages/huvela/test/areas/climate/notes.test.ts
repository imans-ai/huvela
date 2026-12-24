/**
 * The countries' survey notes (`climate.surveyNotes`): the Brazil pack adds the NR-1 note to the
 * templates of an Organization with a Brazilian Legal Entity and the ethics channel and CVV 188 to
 * the invitations of a Person employed there; a country without an implementation adds nothing.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { myInvitations, openRound, scheduleRound, templates } from '../../../server/areas/climate';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { registerPortImplementation } from '../../../server/kernel/country';
import { newId } from '../../../server/kernel/ids';
import { createLegalEntity } from '../../../server/kernel/structure';
import { TimeZone } from '../../../server/kernel/time';
import { brSurveyNotes } from '../../../server/packs/br/climate';
import { linkFor } from '../../support';
import { EVERYONE, SALES, day, window, world } from './world';

const NR1 = 'huvela.climate.surveys.pack_br.not_nr1';
const INTRO = ['huvela.climate.surveys.pack_br.ethics_channel', 'huvela.climate.surveys.pack_br.cvv'];
const ROOT = fictionalCnpjRoot('climate-notes-test:alpha');

let undo: () => void = () => {};
beforeAll(() => {
  undo = registerPortImplementation(brSurveyNotes);
});
afterAll(() => undo());

describe('the survey notes of the countries', () => {
  it('adds nothing for a country without an implementation', async () => {
    const w = await world();
    const shipped = await templates(w.t.ctx, {});
    expect(shipped.every(template => template.countryNoteKeys.length === 0)).toBe(true);

    const scheduled = await scheduleRound(w.t.ctx, { surveyId: w.annual.id, identityMode: 'anonymous', audience: EVERYONE, dimensions: ['unit_top'], unitLevel: 1, ...window(w) });
    await openRound(w.t.ctx, { roundId: scheduled.id }, { expectedVersion: scheduled.version });
    const [invitation] = await myInvitations(w.sales[0]!.user!.ctx, {});
    expect(invitation?.introNoteKeys).toEqual([]);
  });

  it('adds the NR-1 note to the templates and the ethics channel and CVV to a Brazilian employee\'s invitations', async () => {
    const w = await world();
    const brazil = await createLegalEntity(w.t.ctx, {
      country: 'BR', taxId: cnpjOf(ROOT, 1), legalName: 'Alfa Clima Indústria Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
    });
    const shipped = await templates(w.t.ctx, {});
    expect(shipped.every(template => template.countryNoteKeys.join() === NR1)).toBe(true);

    const relationship = w.t.people.addRelationship({ name: 'Vendedora Brasil', legalEntityId: brazil.id, start: day('2021-03-01'), unitIds: [SALES], establishmentId: newId() });
    const user = await w.t.asUser({ id: 'climate-notes-brazil', name: 'Vendedora Brasil' }, { permissions: ['huvela.self.use'] });
    await linkFor(w.t, user, relationship.personId);
    const scheduled = await scheduleRound(w.t.ctx, { surveyId: w.annual.id, identityMode: 'anonymous', audience: EVERYONE, dimensions: ['unit_top'], unitLevel: 1, ...window(w) });
    await openRound(w.t.ctx, { roundId: scheduled.id }, { expectedVersion: scheduled.version });

    const [brazilian] = await myInvitations(user.ctx, {});
    expect(brazilian?.introNoteKeys).toEqual(INTRO);
    const [portuguese] = await myInvitations(w.sales[0]!.user!.ctx, {});
    expect(portuguese?.introNoteKeys).toEqual([]);
  });
});
