<script setup lang="ts">
/**
 * One Position as of the date the page reads: number, title, unit, Job, Establishment, capacity,
 * state and the occupancy derived from its holders (how many, how much of the capacity, never who:
 * the Assignment names them), the holdings over time, and the history of its versions with what
 * each one changed. Editing opens `PositionForm`.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import VersionHistory from '../structure/VersionHistory.vue';
import PositionForm from './PositionForm.vue';
import { type PositionHistoryRow, occupancyColor, positionChanges, stateColor } from './model';
import { usePosition } from './queries';

const props = defineProps<{
  positionId: string;
  on: string;
  canManage: boolean;
}>();
const emit = defineEmits<{ changed: [] }>();

const { t, locale } = useI18n();
const position = usePosition(() => props.positionId, () => props.on);
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));
const numberFormat = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 4 }));
const formatFte = (fte: string) => numberFormat.value.format(Number(fte));

const editOpen = ref(false);

async function saved() {
  await position.refresh();
  emit('changed');
}

function changeSummary(row: PositionHistoryRow, previous: PositionHistoryRow | null): string {
  if (previous === null) return t('huvela.org.positions.history.created');
  const changes = positionChanges(previous, row);
  if (changes.length === 0) return t('huvela.org.positions.history.no_change');
  return changes.map(change => t(`huvela.org.positions.history.changed.${change}`)).join(' · ');
}
</script>

<template>
  <HuvelaRegion
    :query="position"
    :not-found="{ icon: 'i-lucide-layout-grid', title: t('huvela.org.positions.not_found.title'), description: t('huvela.org.positions.not_found.description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <section>
          <ImansSectionHeader
            :title="data.current?.title ?? data.history.at(-1)?.title ?? data.number"
            :description="t('huvela.org.positions.number_line', { number: data.number })"
          >
            <template
              v-if="canManage && data.current"
              #actions
            >
              <UButton
                :label="t('huvela.org.positions.edit')"
                icon="i-lucide-pencil"
                color="neutral"
                variant="outline"
                @click="editOpen = true"
              />
            </template>
          </ImansSectionHeader>
          <p
            v-if="!data.current"
            class="mb-3 text-sm text-muted"
          >
            {{ data.knownFrom ? t('huvela.org.positions.not_yet', { date: formatDate(data.knownFrom) }) : '' }}
          </p>
          <div
            v-if="data.current"
            class="mb-4 flex flex-wrap gap-2"
          >
            <UBadge
              :label="t(`huvela.org.positions.states.${data.current.state}`)"
              :color="stateColor(data.current.state)"
              variant="subtle"
            />
            <UBadge
              :label="t(`huvela.org.positions.occupancy.${data.current.occupancy}`)"
              :color="occupancyColor(data.current.occupancy)"
              variant="subtle"
            />
          </div>
          <dl
            v-if="data.current"
            class="grid grid-cols-1 gap-x-6 gap-y-3 text-sm @md:grid-cols-2"
          >
            <div>
              <dt class="text-muted">
                {{ t('huvela.org.positions.fields.unit') }}
              </dt>
              <dd class="text-highlighted">
                {{ data.current.unitName ?? t('huvela.org.positions.unknown') }}
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t('huvela.org.positions.fields.job') }}
              </dt>
              <dd class="text-highlighted">
                {{ data.current.jobTitle ?? t('huvela.org.positions.unknown') }}
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t('huvela.org.positions.fields.establishment') }}
              </dt>
              <dd class="text-highlighted">
                {{ data.current.establishmentName ?? t('huvela.org.positions.unknown') }}
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t('huvela.org.positions.fields.capacity') }}
              </dt>
              <dd class="text-highlighted">
                {{ t('huvela.org.positions.capacity_use', { used: formatFte(data.current.used), capacity: formatFte(data.current.capacity) }) }}
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t('huvela.org.positions.fields.holders') }}
              </dt>
              <dd class="text-highlighted">
                {{ t('huvela.org.positions.holders_count', { count: data.current.holders }, data.current.holders) }}
              </dd>
            </div>
            <div v-if="data.current.overlapUntil">
              <dt class="text-muted">
                {{ t('huvela.org.positions.fields.overlap_until') }}
              </dt>
              <dd class="text-highlighted">
                {{ formatDate(data.current.overlapUntil) }}
              </dd>
            </div>
          </dl>
        </section>
        <section>
          <ImansSectionHeader
            :title="t('huvela.org.positions.holdings.title')"
            :description="t('huvela.org.positions.holdings.description')"
            :level="3"
          />
          <p
            v-if="data.holdings.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.org.positions.holdings.none') }}
          </p>
          <ul
            v-else
            class="flex flex-col gap-2 text-sm"
          >
            <li
              v-for="(holding, index) in data.holdings"
              :key="index"
              class="flex flex-wrap justify-between gap-2 border-b border-default py-2 last:border-b-0"
            >
              <span class="text-highlighted">
                {{ holding.until
                  ? t('huvela.org.positions.holdings.between', { from: formatDate(holding.from), until: formatDate(holding.until) })
                  : t('huvela.org.positions.holdings.since', { from: formatDate(holding.from) }) }}
              </span>
              <span class="text-muted">
                {{ t('huvela.org.positions.holdings.fte', { fte: formatFte(holding.fte) }) }}
              </span>
            </li>
          </ul>
        </section>
        <section>
          <ImansSectionHeader
            :title="t('huvela.org.positions.versions.title')"
            :description="t('huvela.org.positions.versions.description')"
            :level="3"
          />
          <VersionHistory
            :rows="data.history"
            :on="data.on"
          >
            <template #version="{ row, previous }">
              <p>{{ changeSummary(row, previous) }}</p>
              <p class="text-muted">
                {{ [row.title, t(`huvela.org.positions.states.${row.state}`)].join(' · ') }}
              </p>
            </template>
          </VersionHistory>
        </section>
        <PositionForm
          v-model:open="editOpen"
          :position="data.current"
          :on="data.on"
          @saved="saved"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
