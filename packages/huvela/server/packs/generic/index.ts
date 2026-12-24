/**
 * The `generic` Country Pack (countries without a pack of their own): the pack and its port
 * implementations in one sub-folder per module (ADR 0005, ADR 0010). It implements no statutory
 * port and ships no Statutory Dataset. It imports only `ports.ts` of modules and the pure kernel
 * modules.
 *
 * - `country/`: the identifier port, as opaque text.
 */
export { generic } from './pack';
export { genericIdentifiers } from './country/identifiers';
