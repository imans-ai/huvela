/**
 * Operation group `screens` of the `intranet` area, client side: the Notice Screen (`NoticeScreen`)
 * and the Read Confirmation at an enrolled kiosk (`KioskConfirmations`), with the reads and
 * commands behind them. Re-exported by the area's client entry (`app/areas/intranet/index.ts`).
 * Never imports `server/`; `./types.ts` mirrors the routes. Both run only on an enrolled Device,
 * which needs the Host's device page route.
 */
export { useKioskConfirm, useKioskConfirmations, useScreenFeed } from './queries';
export { KIOSK_IDLE_SECONDS, SCREEN_REFRESH_SECONDS, keepIndex, stepIndex } from './rotation';
export type {
  KioskAnnouncement, KioskConfirmResult, KioskConfirmationsView, KioskRefusal, KioskWorkerInput, ScreenAnnouncement, ScreenFeedView,
} from './types';
export { default as KioskConfirmations } from './KioskConfirmations.vue';
export { default as NoticeScreen } from './NoticeScreen.vue';
