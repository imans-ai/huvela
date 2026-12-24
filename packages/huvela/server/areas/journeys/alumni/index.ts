/**
 * Operation group `alumni` of the `journeys` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/journeys/index.ts`), which lists one line
 * per group.
 */
export { alumniExpiry, alumniKind } from './kinds';
export { alumni, contactInput, enrol, expireMembership, exportAlumni, formerPortal, withdraw } from './membership';
export { expireRehireNote, readRehireAdvice, rehireAdvice, rehireExpiry } from './rehire';
