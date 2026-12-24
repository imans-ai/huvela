<script setup lang="ts">
/**
 * What opening a Round would decide, next to its settings: Survey Coverage (who is in scope, who
 * can be invited and why not), the minimum, a participation slider whose sentence reads the
 * suppression forecast from admitted counts ("at 60% participation, 4 of 11 groups would be
 * hidden"), and its twin, the Reporting Groups table with what each would show at that
 * participation. Counts only: the preview names nobody, and the forecast is the least the Release
 * would hide.
 */
import { computed, ref } from 'vue';
import { HuvelaTable } from '../../../kernel/screens';
import { type AudiencePreviewView, type ReportingGroupView, forecastAt } from './model';

const props = defineProps<{ preview: AudiencePreviewView }>();
const { t } = useI18n();

const participation = ref(60);
function setParticipation(value: number | undefined): void {
  if (value !== undefined) participation.value = value;
}
const point = computed(() => forecastAt(props.preview.forecast, participation.value));
const expected = (admitted: number) => Math.floor((admitted * participation.value) / 100);
const shownAt = (group: ReportingGroupView) => props.preview.reportingGroupMinimum === null || expected(group.admitted) >= props.preview.reportingGroupMinimum;

const groupName = (group: ReportingGroupView) => {
  const top = group.unitTopName ?? t('huvela.climate.rounds.preview.unit_unnamed');
  if (group.residual) return t('huvela.climate.rounds.preview.residual', { unit: top });
  const [member] = group.members;
  if (!member || member.id === 'direct') return t('huvela.climate.rounds.preview.direct', { unit: top });
  return member.name ?? t('huvela.climate.rounds.preview.unit_unnamed');
};

const columns = computed(() => [
  { id: 'name', header: t('huvela.climate.rounds.preview.group') },
  { id: 'admitted', header: t('huvela.climate.rounds.preview.admitted') },
  { id: 'forecast', header: t('huvela.climate.rounds.preview.at_participation', { percent: participation.value }) },
]);
</script>

<template>
  <div class="flex flex-col gap-6">
    <UAlert
      v-if="preview.refusal"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      :title="t('huvela.climate.rounds.preview.cannot_open')"
      :description="t(`huvela.climate.errors.${preview.refusal.rule}`, { minimum: preview.minimum, reachable: preview.coverage.reachable })"
    />
    <div class="grid gap-3 @3xl:grid-cols-3">
      <div class="flex flex-col gap-1 rounded-md border border-default p-4">
        <span class="text-sm text-muted">{{ t('huvela.climate.rounds.preview.in_scope') }}</span>
        <span class="font-heading text-2xl font-medium text-highlighted">{{ preview.coverage.inScope }}</span>
      </div>
      <div class="flex flex-col gap-1 rounded-md border border-default p-4">
        <span class="text-sm text-muted">{{ t('huvela.climate.rounds.preview.reachable') }}</span>
        <span class="font-heading text-2xl font-medium text-highlighted">{{ preview.coverage.reachable }}</span>
        <span
          v-if="preview.coverage.coverage !== null"
          class="text-sm text-muted"
        >{{ t('huvela.climate.rounds.coverage_short', { percent: preview.coverage.coverage }) }}</span>
      </div>
      <div class="flex flex-col gap-1 rounded-md border border-default p-4">
        <span class="text-sm text-muted">{{ t('huvela.climate.rounds.preview.minimum') }}</span>
        <span class="font-heading text-2xl font-medium text-highlighted">{{ preview.minimum }}</span>
        <span
          v-if="preview.reportingGroupMinimum !== null"
          class="text-sm text-muted"
        >{{ t('huvela.climate.rounds.preview.group_minimum', { minimum: preview.reportingGroupMinimum }) }}</span>
      </div>
    </div>
    <ul class="flex flex-col gap-1 text-sm text-muted">
      <li v-if="preview.notReachable.noUser > 0">
        {{ t('huvela.climate.rounds.preview.no_user', { count: preview.notReachable.noUser }, preview.notReachable.noUser) }}
      </li>
      <li v-if="preview.notReachable.fatigue > 0">
        {{ t('huvela.climate.rounds.preview.fatigue', { count: preview.notReachable.fatigue }, preview.notReachable.fatigue) }}
      </li>
      <li v-if="preview.ambiguous > 0">
        {{ t('huvela.climate.rounds.preview.ambiguous', { count: preview.ambiguous }, preview.ambiguous) }}
      </li>
      <li v-if="!preview.coverage.representative && preview.coverage.coverage !== null">
        <UBadge
          :label="t('huvela.climate.rounds.not_representative')"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
        />
      </li>
    </ul>
    <UAlert
      v-if="preview.totalOnly"
      color="neutral"
      variant="subtle"
      icon="i-lucide-info"
      :description="t('huvela.climate.rounds.preview.total_only', { minimum: preview.minimum })"
    />

    <div
      v-if="point"
      class="flex flex-col gap-3"
    >
      <UFormField
        name="participation"
        :label="t('huvela.climate.rounds.preview.participation')"
        :help="t('huvela.climate.rounds.preview.participation_help')"
      >
        <USlider
          :model-value="participation"
          :min="10"
          :max="100"
          :step="10"
          :aria-label="t('huvela.climate.rounds.preview.participation')"
          @update:model-value="setParticipation"
        />
      </UFormField>
      <p
        class="text-default"
        aria-live="polite"
      >
        {{ point.nothing
          ? t('huvela.climate.rounds.preview.forecast_nothing', { percent: point.participation })
          : t('huvela.climate.rounds.preview.forecast', { percent: point.participation, hidden: point.hidden, cells: point.cells }, point.cells) }}
      </p>
    </div>

    <HuvelaTable
      v-if="preview.groups.length > 0"
      :data="preview.groups"
      :caption="t('huvela.climate.rounds.preview.groups')"
    >
      <template #table>
        <UTable
          :data="[...preview.groups]"
          :columns="columns"
          :caption="t('huvela.climate.rounds.preview.groups')"
        >
          <template #name-cell="{ row }">
            <div class="flex flex-col">
              <span class="font-medium text-highlighted">{{ groupName(row.original) }}</span>
              <span
                v-if="row.original.residual"
                class="text-sm text-muted"
              >{{ row.original.members.map(member => member.id === 'direct' ? t('huvela.climate.rounds.preview.direct_short') : member.name ?? '—').join(', ') }}</span>
            </div>
          </template>
          <template #admitted-cell="{ row }">
            {{ row.original.admitted }}
          </template>
          <template #forecast-cell="{ row }">
            <UBadge
              :label="shownAt(row.original) ? t('huvela.climate.rounds.preview.shown') : t('huvela.climate.rounds.preview.hidden')"
              :icon="shownAt(row.original) ? 'i-lucide-eye' : 'i-lucide-eye-off'"
              :color="shownAt(row.original) ? 'success' : 'neutral'"
              variant="subtle"
            />
          </template>
        </UTable>
      </template>
      <template #card="{ row }">
        <div class="flex flex-col gap-1">
          <span class="font-medium text-highlighted">{{ groupName(row) }}</span>
          <span class="text-sm text-muted">
            {{ t('huvela.climate.rounds.preview.admitted_count', { count: row.admitted }, row.admitted) }} · {{ shownAt(row) ? t('huvela.climate.rounds.preview.shown') : t('huvela.climate.rounds.preview.hidden') }}
          </span>
        </div>
      </template>
    </HuvelaTable>
  </div>
</template>
