import { type LibrarySearchGroup, intranetSearchHits } from '../../areas/intranet';
import { defineSearchSource, registerSearchSource } from '../../kernel/nav';

const groups = ['publications', 'spaces', 'events', 'library_items'] as const satisfies readonly LibrarySearchGroup[];
const sources = groups.map((group, index) => defineSearchSource({
  key: `intranet.${group}`, labelKey: `huvela.intranetLibrary.search.${group}`, order: 200 + index * 10, permission: 'huvela.intranet.view',
  search: (ctx, { folded, limit }) => intranetSearchHits(ctx, { group, folded, limit }),
}));

export function registerSearch(): void {
  for (const source of sources) registerSearchSource(source);
}
