/**
 * Composition registration of the `custom-fields` kernel module: its subject kinds and the example
 * Extensible Entity (an Employment Relationship, until the people area registers it). Run once at
 * boot by the composition root.
 */
import { registerCustomFields } from '../kernel/custom-fields';

export function register(): void {
  registerCustomFields();
}
