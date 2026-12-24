/**
 * Operation group `figures` of the `insights` area, client side: its composables and components,
 * re-exported by the area's client entry (`app/areas/insights/index.ts`). Never imports `server/`.
 */
export const figureCopy = 'huvela.insights.figures';
export type FigureScope = { kind: 'organization' } | { kind: 'legal_entity' | 'establishment'; id: string };
type Fact = string | number | boolean | null;
export interface OfficialFigure {
  code: string;
  legalBasis: string;
  scope: FigureScope;
  date: string;
  name: string;
  href: string;
  memory: { status: string; facts?: Readonly<Record<string, Fact>>; breakdown?: readonly Readonly<Record<string, Fact>>[] };
}
export { default as FigureMemory } from './FigureMemory.vue';
