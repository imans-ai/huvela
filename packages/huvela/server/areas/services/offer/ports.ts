/**
 * Ports declared by operation group `offer` of the `services` area. Re-exported by the area's
 * `ports.ts`, which other modules' composition files import.
 *
 * - The three registries: `registerService` (a Linked Service), `registerRequestSource` (a source of
 *   My requests), `registerRelatedRecordKind` (a record a Service Request may link to). See
 *   `registry.ts`.
 * - `askHrRecordLinkKind`: the "Ask HR" record link an announcement carries ("Questions? Ask HR"
 *   opens the person's catalogue, or a named Service). The intranet declares its record link
 *   registry; until it does, nothing registers this kind, and its registration is one line in a
 *   composition file then. `resolve` answers what the viewer may follow, or `null`.
 */
import type { Context } from '../../../kernel/http';
import { type AskHrLink, askHrLink } from './catalog';
import { OFFER_KEY } from './kinds';

export {
  registerRelatedRecordKind, registerRequestSource, registerService,
} from './registry';
export type {
  LinkedServiceDefinition, RelatedRecordKindDefinition, RequestSourceDefinition, RequestSourceRequest, RequestSourceRow, SearchTerms, ServiceViewerFacts,
} from './registry';

/** A record link kind another module renders as a chip, checked against the viewer. */
export interface AskHrRecordLinkKind {
  readonly key: 'services.ask_hr';
  readonly labelKey: string;
  /** `ref` is a Service key, or `null` for the catalogue. */
  resolve(ctx: Context, ref: string | null): Promise<AskHrLink | null>;
}

export const askHrRecordLinkKind: AskHrRecordLinkKind = Object.freeze({
  key: 'services.ask_hr',
  labelKey: `${OFFER_KEY}.ask_hr`,
  resolve: (ctx: Context, ref: string | null) => askHrLink(ctx, { serviceKey: ref }),
});
