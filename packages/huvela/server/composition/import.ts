/**
 * Composition registration of the `import` kernel module: the Import Run's subject kind, the
 * disposal handler, the validation and commit jobs and the demonstration sheet. Run once at boot by
 * the composition root, in a fixed order. Areas register their own sheets from their own
 * composition files.
 */
import { registerImport } from '../kernel/import';

export function register(): void {
  registerImport();
}
