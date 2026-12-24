/**
 * Operation group `offer` of the `services` area, client side: the catalogue (`useServiceCatalog`,
 * `ServiceCatalog`), one Service (`useService`) and My requests (`useMyRequests`,
 * `MyRequestsList`). Re-exported by the area's client entry (`app/areas/services/index.ts`). Never
 * imports `server/`; `./types.ts` mirrors the routes.
 */
import { registerTeamBlock } from '../../people';
import TeamServicesBlock from './TeamServicesBlock.vue';

registerTeamBlock({ id: 'services.team_status', labelKey: 'huvela.services.team.title', order: 30, component: TeamServicesBlock });

export { useMyRequests, useService, useServiceCatalog } from './queries';
export { categoryIcon, serviceName, serviceSummary, stateColor, textOf as serviceText } from './labels';
export { MY_REQUEST_SCOPES, MY_REQUEST_STATES, SERVICE_CATEGORIES } from './types';
export type { CatalogView, MyRequestScope, MyRequestState, MyRequestView, MyRequestsView, ServiceCategory, ServiceText, ServiceView } from './types';
export { default as MyRequestsList } from './MyRequestsList.vue';
export { default as ServiceCatalog } from './ServiceCatalog.vue';
export { default as MyServiceBulletins } from './MyServiceBulletins.vue';
export { default as ServiceBulletins } from './ServiceBulletins.vue';
export type { BulletinView } from './types';
export { default as BulletinSettings } from './BulletinSettings.vue';
