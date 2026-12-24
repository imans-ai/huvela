/**
 * Operation group `screens` of the `intranet` area, server side (ADR 0173): Notice Screens,
 * re-exported by the area's entry point (`server/areas/intranet/index.ts`).
 *
 * - `enrolNoticeScreen(ctx, { name, establishmentId, audience?, locale?, rotationSeconds? })`
 *   (`huvela.intranet.configure`) answers `{ device, credential, screen }`, the credential this once.
 * - `screenFeed(ctx, {})`: the common-area announcements of the screen's Audience, for the device
 *   principal of a Notice Screen only.
 * - `registerScreens()` (composition): the subject kind; `registerIntranetDevices()` in
 *   `server/composition/intranet/devices.ts` declares both Device Capabilities of the area.
 *
 * Hidden: the Device's enrolment, the default Audience of the Establishment, the screen's own
 * predicate (official Spaces, common-area, live, unmoderated, addressing a member), the language
 * fallback, the order and the cap, and dropping images. A Notice Screen identifies nobody and
 * never receives a PIN or personal data.
 */
export { NOTICE_SCREEN_CAPABILITY, ROTATION_SECONDS, SCREEN_ITEMS, enrolNoticeScreen, noticeScreenKind, screenFeed } from './screens';
export type { EnrolNoticeScreenInput, EnrolledNoticeScreen, NoticeScreenView, ScreenAnnouncement, ScreenFeedView } from './screens';
export { registerScreens } from './registration';
export * as screensInputs from './inputs';
