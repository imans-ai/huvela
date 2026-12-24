/**
 * The pure half of the client conventions (`app/kernel/screens`): how a failed request of the
 * screens API becomes a page state and a message, and which rows of a section a landing page lists.
 */
import { describe, expect, it } from 'vitest';
import { describeFailure } from '../../app/kernel/screens/failure';
import { sectionRows } from '../../app/kernel/screens/landing';

/** What `$fetch` and `useAsyncData` hand a page when the screens API answers with an error. */
const httpError = (statusCode: number, data: unknown) => Object.assign(new Error(`HTTP ${statusCode}`), { statusCode, data });

describe('describing a failed request', () => {
  it('turns a missing Permission or Grant into the no-access state', () => {
    for (const code of ['no_permission', 'no_access']) {
      expect(describeFailure(httpError(403, { code, i18nKey: `huvela.errors.${code}` }))).toMatchObject({
        code, state: 'no-access', i18nKey: `huvela.errors.${code}`,
      });
    }
  });

  it('turns not_found into the not-found state', () => {
    expect(describeFailure(httpError(404, { code: 'not_found', i18nKey: 'huvela.errors.not_found', params: { subject: 'person' } })))
      .toEqual({ code: 'not_found', state: 'not-found', i18nKey: 'huvela.errors.not_found', params: { subject: 'person' }, fields: [] });
  });

  it('keeps the fields of invalid input, for a form to mark', () => {
    const failure = describeFailure(httpError(400, {
      code: 'invalid_input',
      i18nKey: 'huvela.errors.invalid_input',
      details: { issues: [{ path: ['name'], code: 'too_small' }, { path: ['address', 'city'], code: 'invalid_type' }] },
    }));
    expect(failure).toMatchObject({ code: 'invalid_input', state: 'error', fields: ['name', 'address.city'] });
  });

  it('shows the correlation id of an internal error', () => {
    expect(describeFailure(httpError(500, { code: 'internal', i18nKey: 'huvela.http.internal_error', params: { correlationId: 'c-123456789' } })))
      .toMatchObject({ code: 'internal', state: 'error', i18nKey: 'huvela.http.internal_error', params: { correlationId: 'c-123456789' } });
  });

  it('says Huvela could not be reached when there is no answer at all', () => {
    expect(describeFailure(new TypeError('fetch failed'))).toEqual({
      code: 'unreachable', state: 'error', i18nKey: 'huvela.nav.states.unreachable', params: {}, fields: [],
    });
  });

  it('falls back on the status when the body is not the screens API\'s', () => {
    expect(describeFailure(httpError(403, '<html>'))).toMatchObject({ code: 'no_permission', state: 'no-access', i18nKey: 'huvela.errors.no_permission' });
    expect(describeFailure(httpError(502, null))).toMatchObject({ code: 'internal', state: 'error', i18nKey: 'huvela.nav.states.unreachable' });
  });
});

describe('the rows a landing page lists', () => {
  const manifests = [
    { code: 'host', nav: [{ id: 'me', items: [{ id: 'host-row', labelKey: 'host.row', to: '/settings/users', permission: 'host.users.view' }] }] },
    {
      code: 'huvela',
      nav: [
        { id: 'home', items: [{ id: 'huvela-home', labelKey: 'huvela.nav.items.home', to: '/huvela', permission: 'huvela.self.use' }] },
        {
          id: 'me',
          items: [
            { id: 'huvela-me', labelKey: 'huvela.nav.items.me', to: '/huvela/me', permission: 'huvela.self.use' },
            { id: 'record', labelKey: 'huvela.people.nav.record', to: '/huvela/me/record', icon: 'i-lucide-id-card', permission: 'huvela.self.use' },
            { id: 'payslips', labelKey: 'huvela.payroll.nav.payslips', to: '/huvela/me/payslips', permission: 'huvela.payslips.view' },
            { id: 'privacy', labelKey: 'huvela.people.nav.my_privacy', to: '/huvela/me/privacy', disabled: true, permission: 'huvela.self.use' },
            {
              id: 'time', labelKey: 'huvela.time.nav.group', children: [
                { id: 'punches', labelKey: 'huvela.time.nav.punches', to: '/huvela/me/time', permission: 'huvela.self.use' },
                { id: 'soon', labelKey: 'huvela.time.nav.soon', disabled: true, permission: 'huvela.self.use' },
              ],
            },
          ],
        },
      ],
    },
  ];
  const holding = (...codes: string[]) => (permission: string) => codes.includes(permission);

  it('lists the section\'s rows the viewer may open, children included, a disabled row marked as coming, without the landing itself', () => {
    const rows = sectionRows(manifests, { app: 'huvela', section: 'me', can: holding('huvela.self.use'), exclude: '/huvela/me' });
    expect(rows).toEqual([
      { id: 'record', labelKey: 'huvela.people.nav.record', to: '/huvela/me/record', icon: 'i-lucide-id-card', comingSoon: false },
      { id: 'privacy', labelKey: 'huvela.people.nav.my_privacy', to: '/huvela/me/privacy', icon: undefined, comingSoon: true },
      { id: 'punches', labelKey: 'huvela.time.nav.punches', to: '/huvela/me/time', icon: undefined, comingSoon: false },
    ]);
  });

  it('lists nothing when no row applies, which the page shows as "nothing here for you"', () => {
    expect(sectionRows(manifests, { app: 'huvela', section: 'me', can: holding(), exclude: '/huvela/me' })).toEqual([]);
    expect(sectionRows(manifests, { app: 'huvela', section: 'governance', can: holding('huvela.self.use') })).toEqual([]);
  });
});
