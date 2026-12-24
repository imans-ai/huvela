/**
 * How the results screens word a group, a Theme, a metric and a count, in the reader's locale.
 * Shared by the components of this folder.
 */
import { localized } from '../surveys/model';
import { type PublishedCount, countText } from '../rounds/model';
import { ENPS_COLUMN, type GroupLabel, type MetricView, type ThemeRef, labelCopy, rowLabels, signed } from './model';

export function useResultsText() {
  const { t, locale } = useI18n();

  function labelText(label: GroupLabel): string {
    const copy = labelCopy(label);
    if (copy.key === 'name') return copy.name;
    if (copy.key === 'unknown') return t('huvela.climate.results.groups.unknown');
    if (copy.key === 'code') return t(`huvela.climate.results.values.${copy.dimension}.${copy.value}`);
    const name = copy.name ?? t('huvela.climate.results.groups.unnamed');
    if (copy.key === 'residual') return t('huvela.climate.results.groups.residual', { unit: name });
    if (copy.key === 'direct') return t('huvela.climate.results.groups.direct', { unit: name });
    return name;
  }

  /** A row's name: the Organization for the total, else its groups. */
  function groupText(labels: readonly GroupLabel[]): string {
    if (labels.length === 0) return t('huvela.climate.results.groups.total');
    return rowLabels(labels).map(labelText).join(' · ');
  }

  function themeName(code: string, themes: readonly ThemeRef[]): string {
    if (code === ENPS_COLUMN) return t('huvela.climate.surveys.themes.enps');
    const theme = themes.find(item => item.code === code);
    return theme?.name ? localized(theme.name, locale.value) : t(`huvela.climate.surveys.themes.${code}`);
  }

  /** What a cell reads as in words, for its popover and the phone list. */
  function metricText(metric: MetricView): string {
    if (metric.state === 'value') return t('huvela.climate.results.metric.value', { value: metric.value });
    if (metric.state === 'hidden') return t('huvela.climate.results.metric.hidden', { minimum: metric.minimum });
    if (metric.state === 'not_asked') return t('huvela.climate.results.metric.not_asked');
    return t('huvela.climate.results.metric.bands', {
      bands: metric.bands.map(band => t('huvela.climate.results.band_share', { band: t(`huvela.climate.results.bands.${band.value}`), percent: band.percent })).join(', '),
    });
  }

  function deltaText(metric: MetricView): string | null {
    if (metric.state !== 'value' || metric.delta === null) return null;
    const points = signed(metric.delta.points);
    return metric.delta.small ? t('huvela.climate.results.delta_small', { points }) : t('huvela.climate.results.delta', { points });
  }

  function answeredText(count: PublishedCount | null): string {
    const read = countText(count);
    if (read.kind === 'exact') return t('huvela.climate.results.answered_exact', { count: read.from }, read.from);
    if (read.kind === 'range') return t('huvela.climate.results.answered_range', { from: read.from, below: read.below ?? 0 });
    if (read.kind === 'open') return t('huvela.climate.results.answered_open', { from: read.from });
    return t('huvela.climate.results.answered_hidden');
  }

  return { labelText, groupText, themeName, metricText, deltaText, answeredText };
}
