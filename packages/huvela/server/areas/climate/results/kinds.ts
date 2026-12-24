/**
 * The keys of operation group `results`: its Host Permissions, the reference Access Profile it
 * ships, its due work and its notification types. Internal to the area; the entry point re-exports
 * what composition and other modules need.
 *
 * Notifications, in the app, optional, carrying no count and naming nobody. Drop Signal values
 * are available on the linked page, which rechecks current cell access to both releases:
 * - `climate.drop_signal`: "a change worth reviewing", to readers of a cell through a Grant,
 *   re-checked against `huvela.climate_results.read` on every read;
 * - `climate.drop_signal_team`: the same to the head of the unit behind a cell, re-checked against
 *   `huvela.climate_results.team`;
 * - `climate.results_shared`: the Round reached `everyone`, to its audience;
 * - `climate.share_date_missed`: the promised date passed before `everyone`, to whoever scheduled it.
 */
import type { PermissionCode } from '@imans/app-kit';
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineNotificationType } from '../../../kernel/notifications';
import { defineWorkKind } from '../../../kernel/scheduler';
import { CLIMATE_RESULTS_EXPORT, CLIMATE_RESULTS_READ } from '../surveys/kinds';

export { CLIMATE_RESULTS_EXPORT, CLIMATE_RESULTS_READ };

/** Results of the groups whose unit the holder heads today. */
export const CLIMATE_RESULTS_TEAM: PermissionCode = 'huvela.climate_results.team';

/** The results reader's reference Access Profile (HR partners, executives). */
export const RESULTS_READER_PROFILE = 'climate.results_reader';

/** The day after the promised share date: tells whoever scheduled the Round if it has not reached `everyone`. */
export const shareDateCheckWork = defineWorkKind('climate.shareDateCheck', z.object({ roundId: Id.schema }));

const CATEGORY = 'huvela.climate.results.notifications.category';
const common = { channels: ['in_app'], mandatory: false, sensitivity: 'normal', categoryKey: CATEGORY } as const;

const resultsPage = ({ subject }: { subject: { id: string } }) => `/huvela/climate/rounds/${subject.id}/results`;

export const dropSignalType = defineNotificationType({
  ...common,
  key: 'climate.drop_signal',
  labelKey: 'huvela.climate.results.notifications.drop_signal.label',
  titleKey: 'huvela.climate.results.notifications.drop_signal.title',
  bodyKey: 'huvela.climate.results.notifications.drop_signal.body',
  descriptionKey: 'huvela.climate.results.notifications.drop_signal.description',
  capability: CLIMATE_RESULTS_READ,
  link: resultsPage,
});

export const dropSignalTeamType = defineNotificationType({
  ...common,
  key: 'climate.drop_signal_team',
  labelKey: 'huvela.climate.results.notifications.drop_signal_team.label',
  titleKey: 'huvela.climate.results.notifications.drop_signal.title',
  bodyKey: 'huvela.climate.results.notifications.drop_signal.body',
  descriptionKey: 'huvela.climate.results.notifications.drop_signal_team.description',
  capability: CLIMATE_RESULTS_TEAM,
  link: () => '/huvela/team/listening',
});

export const resultsSharedType = defineNotificationType({
  ...common,
  key: 'climate.results_shared',
  labelKey: 'huvela.climate.results.notifications.results_shared.label',
  titleKey: 'huvela.climate.results.notifications.results_shared.title',
  bodyKey: 'huvela.climate.results.notifications.results_shared.body',
  descriptionKey: 'huvela.climate.results.notifications.results_shared.description',
  params: { survey: null },
  link: () => '/huvela/me/listening',
});

export const shareDateMissedType = defineNotificationType({
  ...common,
  key: 'climate.share_date_missed',
  labelKey: 'huvela.climate.results.notifications.share_date_missed.label',
  titleKey: 'huvela.climate.results.notifications.share_date_missed.title',
  bodyKey: 'huvela.climate.results.notifications.share_date_missed.body',
  descriptionKey: 'huvela.climate.results.notifications.share_date_missed.description',
  params: { survey: null, promisedOn: null },
  link: resultsPage,
});
