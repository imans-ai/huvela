/**
 * Client entry point of the `people-port` kernel module: what pages and other client code may
 * import (composables, components, Home cards). Never imports `server/` (ADR 0010).
 */
export { default as PersonAvatar } from './PersonAvatar.vue';
