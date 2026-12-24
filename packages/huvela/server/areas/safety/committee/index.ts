/**
 * Operation group `committee` of the `safety` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/safety/index.ts`), which lists one line per
 * group.
 */
export { acknowledgeMinutes, committee, committeeAgenda, committeePopulation, committeeSeatKind, committeeTermKind, endSeat, openElection, openTerm, protectionFindings, recordElectionChallenge, recordResult, registerCandidacy, saveMeeting, seatMember } from './records';
