/**
 * Composition registration of operation group `insights` of the `recruiting` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/recruiting.ts`, in the group order.
 */
export { register } from './analytics';
