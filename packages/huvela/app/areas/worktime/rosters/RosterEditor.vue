<script setup lang="ts">
/**
 * A roster open for planning: its weeks one at a time on the `RosterGrid` (or as a table of
 * Planned Shifts), the draft painted locally and saved with the version it was read at, the
 * check's badges and the publication (`PublishPanel`), and the history of Roster Versions.
 * Members of the Crews the viewer does not plan are counted, never shown.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { type Draft, draftOf, sameDraft, shiftsOf, weeksOf } from './grid';
import PublishPanel from './PublishPanel.vue';
import RosterGrid from './RosterGrid.vue';
import RosterHistory from './RosterHistory.vue';
import RosterTable from './RosterTable.vue';
import { useRoster, useSaveRoster } from './queries';
import type { RosterFinding, RosterView } from './types';

const props = defineProps<{ rosterId: string }>();

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.rosters';
const toast = useToast();

const query = useRoster(() => props.rosterId);
const save = useSaveRoster(() => props.rosterId);

const draft = ref<Draft>(new Map());
const saved = ref<Draft>(new Map());
const week = ref(0);
const view = ref<string>('grid');
const findings = ref<RosterFinding[]>([]);
const historyOpen = ref(false);
const saveError = ref('');

watch(() => query.data, (data) => {
  if (!data) return;
  const loaded = draftOf(data.rows);
  saved.value = loaded;
  draft.value = new Map(loaded);
}, { immediate: true });

watch(() => props.rosterId, () => {
  week.value = 0;
  findings.value = [];
});

const dirty = computed(() => !sameDraft(draft.value, saved.value));
const weeks = computed(() => weeksOf(query.data?.days ?? []));
const days = computed(() => weeks.value[Math.min(week.value, Math.max(weeks.value.length - 1, 0))] ?? []);

const rangeFormat = computed(() => new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }));
const formatDay = (date: string) => rangeFormat.value.format(new Date(`${date}T00:00:00Z`));
const weekLabel = computed(() => {
  const first = days.value[0];
  const last = days.value[days.value.length - 1];
  return first && last ? t(`${KEY}.editor.week`, { from: formatDay(first), to: formatDay(last), index: week.value + 1, total: weeks.value.length }) : '';
});

async function onSave(data: RosterView) {
  saveError.value = '';
  const result = await save.run({
    establishmentId: data.establishmentId,
    name: data.name,
    crewIds: data.crews.map(crew => crew.id),
    from: data.from,
    to: data.to,
    shifts: shiftsOf(draft.value),
  }, { expectedVersion: data.version });
  if (!result) {
    saveError.value = save.message ?? '';
    return;
  }
  toast.add({ title: t(`${KEY}.editor.saved`), color: 'success', icon: 'i-lucide-check' });
  await query.refresh();
}

function onDiscard() {
  draft.value = new Map(saved.value);
}

async function onPublished(number: number) {
  toast.add({ title: t(`${KEY}.publish.done`, { number }), color: 'success', icon: 'i-lucide-send' });
  await query.refresh();
}
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="flex flex-col gap-1">
            <h2 class="text-lg font-medium text-highlighted">
              {{ data.name }}
            </h2>
            <p class="text-sm text-muted">
              {{ [data.establishmentName, data.crews.map(crew => crew.name).join(', '), `${formatDay(data.from)} – ${formatDay(data.to)}`].filter(Boolean).join(' · ') }}
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <UBadge
                v-if="data.current"
                color="neutral"
                variant="subtle"
                icon="i-lucide-circle-check"
              >
                {{ t(`${KEY}.editor.in_force`, { number: data.current.number }) }}
              </UBadge>
              <UBadge
                v-if="data.unpublished"
                color="warning"
                variant="subtle"
                icon="i-lucide-pencil-line"
              >
                {{ t(`${KEY}.editor.unpublished`) }}
              </UBadge>
              <UBadge
                v-if="dirty"
                color="info"
                variant="subtle"
                icon="i-lucide-brush"
              >
                {{ t(`${KEY}.editor.unsaved`) }}
              </UBadge>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <UButton
              variant="outline"
              color="neutral"
              icon="i-lucide-history"
              @click="historyOpen = true"
            >
              {{ t(`${KEY}.history.open`) }}
            </UButton>
            <UButton
              v-if="dirty"
              variant="outline"
              color="neutral"
              icon="i-lucide-undo-2"
              @click="onDiscard"
            >
              {{ t(`${KEY}.editor.discard`) }}
            </UButton>
            <UButton
              icon="i-lucide-save"
              variant="outline"
              color="neutral"
              :disabled="!dirty"
              :loading="save.pending"
              @click="onSave(data)"
            >
              {{ t(`${KEY}.editor.save`) }}
            </UButton>
            <PublishPanel
              v-if="data.canPublish"
              :view="data"
              :dirty="dirty"
              @findings="findings = $event"
              @published="onPublished"
            />
          </div>
        </div>

        <ImansFormError :message="saveError" />
        <UAlert
          v-if="data.hiddenMembers > 0"
          color="neutral"
          variant="subtle"
          icon="i-lucide-eye-off"
          :title="t(`${KEY}.editor.hidden_members`, { count: data.hiddenMembers }, data.hiddenMembers)"
        />

        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <ImansIconButton
              icon="i-lucide-chevron-left"
              :label="t(`${KEY}.editor.previous_week`)"
              :disabled="week === 0"
              @click="week -= 1"
            />
            <span class="text-sm font-medium text-default">{{ weekLabel }}</span>
            <ImansIconButton
              icon="i-lucide-chevron-right"
              :label="t(`${KEY}.editor.next_week`)"
              :disabled="week >= weeks.length - 1"
              @click="week += 1"
            />
          </div>
          <UTabs
            v-model="view"
            :items="[{ label: t(`${KEY}.editor.as_grid`), value: 'grid', icon: 'i-lucide-grid-3x3' }, { label: t(`${KEY}.editor.as_table`), value: 'table', icon: 'i-lucide-table' }]"
            :content="false"
          />
        </div>

        <ImansEmptyState
          v-if="data.rows.length === 0"
          icon="i-lucide-users"
          :heading-level="3"
          :title="t(`${KEY}.editor.no_members_title`)"
          :description="t(`${KEY}.editor.no_members_description`)"
        />
        <RosterGrid
          v-else-if="view === 'grid'"
          v-model:draft="draft"
          :rows="data.rows"
          :days="days"
          :templates="data.templates"
          :findings="findings"
        />
        <RosterTable
          v-else
          :rows="data.rows"
          :days="days"
          :draft="draft"
          :templates="data.templates"
          :findings="findings"
        />

        <RosterHistory
          v-model:open="historyOpen"
          :roster-id="data.id"
          :rows="data.rows"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
