/**
 * Operation group `certifications` of the `learning` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/learning/index.ts`), which lists one line
 * per group.
 */
export { certifications, saveCertification, holdingKind, recognitionKind, retrainingKind, certificationKind } from './policies';
export { grantFromRecord, grantFromSealedRecord, holdings, holdingChanged, suspendHolding, voidHolding } from './holdings';
export { decideRecognition, recognise, recognitions } from './recognitions';
export { raiseRetraining, reactToTrainingTrigger } from './retraining';
