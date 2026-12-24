<script setup lang="ts">
/**
 * Time off › Collective Absences (`/huvela/time-off/collective`): the year ahead as two lanes, the
 * Collective Absences (applied ones solid, the others dashed) and the Blackout Periods (a block
 * striped, a warning dashed, each with its effect in words), and below them the list twin with
 * scope, dates, state and members. HR holding `huvela.time_off.program` drafts a new one here; it
 * is previewed, sent and applied from its own page. On a phone the lanes become the timeline's list
 * by day and the list is one block per Collective Absence.
 */
import { computed, ref } from 'vue';
import {
  COLLECTIVE_STATE_COLOR, CollectiveForm, type CollectiveResult, type CollectiveState, type CollectiveSummary, calendarDays, nextDay, pictureLanes, typeName,
  useBlackoutPeriods, useCollectiveAbsences,
} from '../../../../areas/time-off';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { LaneTimeline, fitScale, useLaneTimelineCopy } from '../../../../kernel/visual';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.time_off.nav.vacation', to: '/huvela/time-off/vacation' }, { labelKey: 'huvela.time_off_collective.page.title' }],
  permission: 'huvela.time_off.view',
});

const { t, locale } = useI18n();
const toast = useToast();
const format = useTimeFormat();
const session = useImansSession();
const canProgram = computed(() => session.can('huvela.time_off.program'));
const KEY = 'huvela.time_off_collective';

const STATES = ['draft', 'pending', 'approved', 'applied', 'rejected', 'cancelled'] as const;
const state = ref<CollectiveState | 'all'>('all');
const stateItems = computed(() => [{ value: 'all' as const, label: t(`${KEY}.page.all_states`) }, ...STATES.map(value => ({ value, label: t(`${KEY}.states.${value}`) }))]);

const list = useCollectiveAbsences(() => ({ state: state.value === 'all' ? null : state.value }));
const blackouts = useBlackoutPeriods();

const formOpen = ref(false);
async function saved(result: CollectiveResult) {
  toast.add({ title: t(`${KEY}.page.drafted`), color: 'success', icon: 'i-lucide-check' });
  await navigateTo(`/huvela/time-off/collective/${result.id}`);
}

const today = new Date().toISOString().slice(0, 10);
const range = { from: today, to: nextDay(`${Number(today.slice(0, 4)) + 1}${today.slice(4, 10)}`) };
const copy = useLaneTimelineCopy(() => t(`${KEY}.picture.title`));
const focused = ref<string>();
const lanes = computed(() => pictureLanes(list.data?.items ?? [], blackouts.data?.items ?? [], {
  collectiveLane: t(`${KEY}.picture.collective_lane`),
  blackoutLane: t(`${KEY}.picture.blackout_lane`),
  state: value => t(`${KEY}.states.${value}`),
  effect: value => t(`${KEY}.blackouts.effects.${value}`),
  scope: name => name ?? t(`${KEY}.scope_unknown`),
}, id => `/huvela/time-off/collective/${id}`));

const typeLabel = (row: CollectiveSummary) => typeName({ code: row.typeCode, labelKey: row.typeLabelKey, labels: row.typeLabels }, locale.value, key => t(key));
const scopeLabel = (row: CollectiveSummary) => (row.scopeKind === 'legal_entity'
  ? t(`${KEY}.scopes.legal_entity`)
  : row.scope.map(item => item.name ?? t(`${KEY}.scope_unknown`)).join(', '));
const datesLabel = (row: CollectiveSummary) => row.periods.map(period => `${format.date(period.startsOn)} – ${format.date(period.endsOn)}`).join(' · ');
const membersLabel = (row: CollectiveSummary) => (row.counts
  ? t(`${KEY}.page.members_applied`, { included: row.counts.included, excluded: row.counts.excluded, failed: row.counts.failed })
  : t(`${KEY}.page.members_preview`));

const columns = computed(() => [
  { accessorKey: 'name', header: t(`${KEY}.columns.name`) },
  { id: 'scope', header: t(`${KEY}.columns.scope`) },
  { id: 'dates', header: t(`${KEY}.columns.dates`) },
  { id: 'state', header: t(`${KEY}.columns.state`) },
  { id: 'members', header: t(`${KEY}.columns.members`) },
]);
const empty = computed(() => ({ icon: 'i-lucide-factory', title: t(`${KEY}.page.empty.title`), description: t(`${KEY}.page.empty.description`) }));
</script>

<template>
  <ImansPage
    id="huvela-time-off-collective"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-factory"
        :title="t(`${KEY}.page.title`)"
        :description="t(`${KEY}.page.intro`)"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #filters>
          <USelect
            v-model="state"
            :items="stateItems"
            :aria-label="t(`${KEY}.page.filter`)"
            class="w-full @3xl:w-56"
          />
        </template>
        <template #actions>
          <UButton
            :label="t(`${KEY}.page.blackouts_link`)"
            icon="i-lucide-calendar-x"
            color="neutral"
            variant="outline"
            to="/huvela/time-off/blackouts"
          />
          <UButton
            v-if="canProgram"
            :label="t(`${KEY}.page.new`)"
            icon="i-lucide-plus"
            color="primary"
            @click="formOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>

    <HuvelaRegion
      :query="list"
      :empty="empty"
    >
      <template #default="{ data }">
        <div class="@container flex flex-col gap-8">
          <section
            class="flex flex-col gap-2"
            :aria-label="t(`${KEY}.picture.title`)"
          >
            <p class="text-sm text-muted">
              {{ t(`${KEY}.picture.legend`) }}
            </p>
            <LaneTimeline
              v-model:focused="focused"
              :lanes="lanes"
              :scale="fitScale(range)"
              :range="range"
              :copy="copy"
            />
          </section>
          <HuvelaTable
            :data="data.items"
            :caption="t(`${KEY}.page.list`)"
          >
            <template #table>
              <UTable
                :data="[...data.items]"
                :columns="columns"
                :caption="t(`${KEY}.page.list`)"
              >
                <template #name-cell="{ row }">
                  <div class="flex flex-col">
                    <NuxtLink
                      :to="`/huvela/time-off/collective/${row.original.id}`"
                      class="font-medium text-highlighted hover:underline"
                    >
                      {{ row.original.name }}
                    </NuxtLink>
                    <span class="text-sm text-muted">{{ typeLabel(row.original) }}</span>
                  </div>
                </template>
                <template #scope-cell="{ row }">
                  <span class="whitespace-normal">{{ scopeLabel(row.original) }}</span>
                </template>
                <template #dates-cell="{ row }">
                  <div class="flex flex-col whitespace-normal">
                    <span>{{ datesLabel(row.original) }}</span>
                    <span class="text-sm text-muted">{{ t(`${KEY}.page.days`, { days: calendarDays(row.original.periods) }, calendarDays(row.original.periods)) }}</span>
                  </div>
                </template>
                <template #state-cell="{ row }">
                  <UBadge
                    :label="t(`${KEY}.states.${row.original.state}`)"
                    :color="COLLECTIVE_STATE_COLOR[row.original.state]"
                    variant="subtle"
                  />
                </template>
                <template #members-cell="{ row }">
                  <span class="whitespace-normal">{{ membersLabel(row.original) }}</span>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <NuxtLink
                :to="`/huvela/time-off/collective/${row.id}`"
                class="flex min-h-16 flex-col gap-1 py-3"
              >
                <span class="font-medium text-highlighted">{{ row.name }}</span>
                <span class="text-sm text-default">{{ scopeLabel(row) }}</span>
                <span class="text-sm text-default">{{ datesLabel(row) }}</span>
                <span class="text-sm text-muted">{{ membersLabel(row) }}</span>
                <UBadge
                  class="self-start"
                  :label="t(`${KEY}.states.${row.state}`)"
                  :color="COLLECTIVE_STATE_COLOR[row.state]"
                  variant="subtle"
                />
              </NuxtLink>
            </template>
          </HuvelaTable>
        </div>
      </template>
    </HuvelaRegion>

    <CollectiveForm
      v-model:open="formOpen"
      @saved="saved"
    />
  </ImansPage>
</template>
