<script setup lang="ts">
/**
 * One Country Pack on the Country packs page: the countries it serves and the Organization's
 * countries among them, what it supports on the page's date, and its Statutory Datasets with each
 * version's dates; a version that leaves part of the official table out is marked incomplete,
 * with the pack's note.
 */
import { blankTableHeader } from '../screens';
import { useTimeFormat } from '../time';
import { type PackRow, levelColor, periodCopy } from './capabilities';

const props = defineProps<{ pack: PackRow }>();

const { t, locale, localeProperties } = useI18n();
const format = useTimeFormat();

const regionNames = computed(() => new Intl.DisplayNames([localeProperties.value.language ?? locale.value], { type: 'region', fallback: 'code' }));
const countryName = (code: string) => regionNames.value.of(code) ?? code;

const capabilityColumns = computed(() => [
  { accessorKey: 'port', header: t('huvela.country.page.capabilities.port') },
  { accessorKey: 'level', header: t('huvela.country.page.capabilities.level') },
  { accessorKey: 'period', header: t('huvela.country.page.capabilities.period') },
  { accessorKey: 'notes', header: t('huvela.country.page.capabilities.notes') },
]);

const capabilityRows = computed(() => props.pack.capabilities.map((row) => {
  const period = periodCopy(row);
  const params = Object.fromEntries(Object.entries(period.params).map(([name, date]) => [name, format.date(date)]));
  return {
    id: row.port,
    port: row.statutory ? `${t(row.labelKey)} · ${t('huvela.country.page.capabilities.statutory')}` : t(row.labelKey),
    level: row.level,
    levelLabel: t(`huvela.country.levels.${row.level}`),
    period: t(`huvela.country.page.capabilities.${period.key}`, params),
    notes: row.notes.map(note => t(note)).join(' '),
  };
}));

const datasetColumns = computed(() => [
  { accessorKey: 'dataset', header: t('huvela.country.page.datasets.dataset') },
  { accessorKey: 'version', header: t('huvela.country.page.datasets.version') },
  { accessorKey: 'valid', header: t('huvela.country.page.datasets.valid') },
  { accessorKey: 'published', header: t('huvela.country.page.datasets.published') },
  { accessorKey: 'coverage', header: t('huvela.country.page.datasets.coverage') },
  { accessorKey: 'status', header: blankTableHeader },
]);

/** One row per version; the version in force carries the dataset's status, or the last one when none is. */
const datasetRows = computed(() => props.pack.datasets.flatMap(dataset => dataset.versions.map((version, index) => {
  const flagged = dataset.currentVersion === null ? index === dataset.versions.length - 1 : version.version === dataset.currentVersion;
  return {
    id: `${dataset.key}:${version.version}`,
    dataset: t(dataset.labelKey),
    version: version.version,
    valid: version.validTo
      ? t('huvela.country.page.capabilities.between', { from: format.date(version.validFrom), until: format.date(version.validTo) })
      : t('huvela.country.page.capabilities.from', { from: format.date(version.validFrom) }),
    published: format.date(version.publishedAt),
    coverage: format.date(version.coverageUntil),
    status: flagged ? dataset.status : null,
    incomplete: version.incomplete ? t(version.incomplete) : null,
  };
})));

const STATUS_COLOR = { current: 'success', stale: 'warning', not_in_force: 'neutral' } as const;
</script>

<template>
  <UCard>
    <ImansSectionHeader
      :title="t(pack.labelKey)"
      :description="t('huvela.country.page.release', { release: pack.release })"
    />
    <dl class="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
      <div>
        <dt class="text-sm text-muted">
          {{ t('huvela.country.page.serves') }}
        </dt>
        <dd class="mt-2 flex flex-wrap items-center gap-2">
          <UBadge
            v-for="country in pack.countries"
            :key="country"
            :label="countryName(country)"
            color="neutral"
            variant="outline"
          />
          <span
            v-if="pack.servesOtherCountries"
            class="text-sm"
          >
            {{ t('huvela.country.page.serves_other') }}
          </span>
        </dd>
      </div>
      <div>
        <dt class="text-sm text-muted">
          {{ t('huvela.country.page.in_use') }}
        </dt>
        <dd class="mt-2 flex flex-wrap items-center gap-2">
          <UBadge
            v-for="country in pack.countriesInUse"
            :key="country"
            :label="countryName(country)"
            color="primary"
            variant="subtle"
          />
          <span
            v-if="pack.countriesInUse.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.country.page.none_in_use') }}
          </span>
        </dd>
      </div>
    </dl>

    <div class="mt-6">
      <ImansSectionHeader
        :title="t('huvela.country.page.capabilities.title')"
        :level="3"
      />
      <UTable
        v-if="capabilityRows.length > 0"
        :data="capabilityRows"
        :columns="capabilityColumns"
      >
        <template #level-cell="{ row }">
          <UBadge
            :label="row.original.levelLabel"
            :color="levelColor(row.original.level)"
            variant="subtle"
          />
        </template>
      </UTable>
      <p
        v-else
        class="text-sm text-muted"
      >
        {{ t('huvela.country.page.capabilities.empty') }}
      </p>
    </div>

    <div class="mt-6">
      <ImansSectionHeader
        :title="t('huvela.country.page.datasets.title')"
        :level="3"
      />
      <UTable
        v-if="datasetRows.length > 0"
        :data="datasetRows"
        :columns="datasetColumns"
      >
        <template #version-cell="{ row }">
          <div class="flex flex-col gap-1">
            <span>{{ row.original.version }}</span>
            <template v-if="row.original.incomplete">
              <UBadge
                :label="t('huvela.country.page.datasets.incomplete')"
                color="warning"
                variant="subtle"
                class="self-start"
              />
              <span class="text-xs text-muted">
                {{ row.original.incomplete }}
              </span>
            </template>
          </div>
        </template>
        <template #status-cell="{ row }">
          <UBadge
            v-if="row.original.status"
            :label="t(`huvela.country.page.datasets.status.${row.original.status}`)"
            :color="STATUS_COLOR[row.original.status]"
            variant="subtle"
          />
        </template>
      </UTable>
      <p
        v-else
        class="text-sm text-muted"
      >
        {{ t('huvela.country.page.datasets.empty') }}
      </p>
    </div>
  </UCard>
</template>
