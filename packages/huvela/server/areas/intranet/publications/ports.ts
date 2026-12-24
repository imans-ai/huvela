/**
 * Ports declared by operation group `publications` of the `intranet` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import type { Context } from '../../../kernel/http';
import type { NavText } from '../../../kernel/nav';

interface RecordLinkKind {
  readonly key: string;
  resolve(ctx: Context, ref: string | null): Promise<{ readonly title: NavText; readonly href: string } | null>;
}

const links = new Map<string, RecordLinkKind>();

export function registerPublicationRecordLink(link: RecordLinkKind): void {
  links.set(link.key, link);
}

export async function resolvePublicationRecordLink(ctx: Context, kind: string, ref: string | null) {
  return await links.get(kind)?.resolve(ctx, ref) ?? null;
}
