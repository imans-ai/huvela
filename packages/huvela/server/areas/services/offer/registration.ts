/**
 * What the `offer` group registers at boot, called from its composition file: the subject kinds of
 * the overlay and of a Desk Service, the capability `huvela.services.for_me` with its stages, and
 * the search source `services.catalog`.
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { defineSearchSource, registerSearchSource } from '../../../kernel/nav';
import { searchCatalog } from './catalog';
import { bulletinKind } from './bulletins';
import { OFFER_KEY, SERVICES_FOR_ME, deskServiceKind, linkedServiceKind } from './kinds';

/** The catalogue's group in search, first of all (Services, Articles, Directory, …). */
const catalogSource = defineSearchSource({
  key: 'services.catalog',
  labelKey: `${OFFER_KEY}.search.catalog`,
  order: 10,
  permission: SERVICES_FOR_ME,
  search: (ctx, { folded, limit }) => searchCatalog(ctx, { folded, limit }),
});

export function registerOffer(): void {
  subjectKinds.register(linkedServiceKind, 'services');
  subjectKinds.register(deskServiceKind, 'services');
  subjectKinds.register(bulletinKind, 'services');
  // The catalogue is the viewer's own. Its self rule is what lets a person open, read and write
  // their own Service Requests (the requester lens); no reporting line reaches through it, so a
  // manager reads a report's request only as the Service allows. Former workers keep it, for the
  // Services opened to `former`; the catalogue filters each
  // Service by its own stages.
  registerCapability(SERVICES_FOR_ME, { owner: 'services', self: 'write', manager: 'none', stages: ['worker', 'former'] });
  registerSearchSource(catalogSource);
}
