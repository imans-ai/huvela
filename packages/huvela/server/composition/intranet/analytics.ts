import { readershipCheckpoints } from '../../areas/intranet';
import { type ReleasedCell, registerBoard, registerReleasedCells } from '../../kernel/analytics';
import { HuvelaError } from '../../kernel/errors';

const copy = 'huvela.intranet.analytics';
const permission = 'huvela.intranet.readership_view';
const measures = ['addressed', 'signIn', 'opened', 'confirmedPersonal', 'confirmedKiosk', 'attested', 'pending', 'notApplicable'] as const;

export function register(): void {
  registerReleasedCells({
    code: 'intranet.readership', labelKey: `${copy}.readership`, permission,
    async read(ctx, { scope, period }) {
      if (scope.kind !== 'organization') throw new HuvelaError('unsupported', { i18nKey: `${copy}.fixedScope` });
      const cells: ReleasedCell[] = [];
      for (const release of await readershipCheckpoints(ctx, period)) {
        for (const cell of release.cells) {
          for (const measure of measures) {
            cells.push({
              key: JSON.stringify([release.publicationId, release.checkpoint, release.dimension, cell.key, measure]),
              coordinates: { announcement: release.publicationId, checkpoint: release.checkpoint, dimension: release.dimension, group: cell.key, measure },
              state: cell.counts === null ? 'suppressed' : 'value',
              value: cell.counts?.[measure] ?? null,
              reason: cell.counts === null ? 'below_minimum' : null,
            });
          }
        }
      }
      return { ruleKey: `${copy}.rule`, releasedAt: null, cells };
    },
  });
  registerBoard({ code: 'intranet.insights', labelKey: `${copy}.readership`, permission, audience: 'hr',
    tiles: [{ key: 'readership', released: 'intranet.readership', display: 'table', months: 3 }],
  });
}
