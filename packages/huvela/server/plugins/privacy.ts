import { privacyDeclarations } from '../composition';
import { registerProcessingDeclarations } from '../kernel/privacy';

/** Registers every module's Processing Registry declarations, read from their `privacy.ts` (ADR 0011). */
export default defineNitroPlugin(() => {
  registerProcessingDeclarations(privacyDeclarations);
});
