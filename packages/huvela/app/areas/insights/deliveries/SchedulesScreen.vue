<script setup lang="ts">
import { useSavedViews } from '../explorer/queries';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

type Cadence = 'week' | 'month';
type Comparison = 'above' | 'below' | 'change';
interface Schedule {
  id: string;
  viewId: string | null;
  state: string;
  version: number;
  lastRun: string | null;
  periodEnd: string;
  pauseReason: string | null;
  cadence: Cadence;
}
interface RuleList { rules: Schedule[]; templates: { code: string }[] }
interface Input {
  viewId: string;
  cadence: Cadence;
  recipientUserIds: string[];
  comparison?: Comparison;
  threshold?: number;
  coordinates?: Record<string, string>;
  openTask?: boolean;
}
const props = defineProps<{ kind: 'alerts' | 'deliveries' }>();
const isAlert = computed(() => props.kind === 'alerts');
const base = computed(() => `/api/huvela/ui/insights/${props.kind}`);
const list = useHuvelaQuery<Schedule[] | RuleList>(() => base.value);
const savedViews = useSavedViews();
const save = useHuvelaCommand<Input, Schedule>('POST', () => base.value);
const pauseId = ref('');
const pause = useHuvelaCommand<Record<string, never>, Schedule>('POST', () => `${base.value}/${pauseId.value}/pause`);
const { t } = useI18n();
const copy = 'huvela.insights.deliveries';
const alertCopy = 'huvela.insights.alerts';
const viewId = ref('');
const cadence = ref<Cadence>('month');
const comparison = ref<Comparison>('above');
const threshold = ref<number>();
const coordinates = ref('');
const openTask = ref(false);
const recipients = ref('');
const cadenceItems = (['week', 'month'] as const).map(value => ({ value, label: t(`${copy}.cadences.${value}`) }));
const comparisonItems = (['above', 'below', 'change'] as const).map(value => ({ value, label: t(`${alertCopy}.comparisons.${value}`) }));
const selectedViews = computed(() => (savedViews.data?.views ?? []).filter(item => item.owned && item.state === 'ok'));
const labelOf = (id: string | null) => selectedViews.value.find(item => item.id === id)?.title ?? t(`${copy}.schedule`);
const rows = (data: Schedule[] | RuleList) => Array.isArray(data) ? data : data.rules;
const templates = (data: Schedule[] | RuleList) => Array.isArray(data) ? [] : data.templates;

async function create() {
  const recipientUserIds = recipients.value.split(',').map(id => id.trim()).filter(Boolean);
  if (!recipientUserIds.length) return;
  const [dimension, coordinate] = coordinates.value.split('=', 2).map(value => value.trim());
  const input = { viewId: viewId.value, cadence: cadence.value, recipientUserIds,
    ...(isAlert.value ? { comparison: comparison.value, threshold: threshold.value, openTask: openTask.value, ...(dimension && coordinate ? { coordinates: { [dimension]: coordinate } } : {}) } : {}) };
  if (await save.run(input, { idempotencyKey: crypto.randomUUID() })) await list.refresh();
}
async function suspend(item: Schedule) {
  pauseId.value = item.id;
  if (await pause.run({}, { expectedVersion: item.version, idempotencyKey: crypto.randomUUID() })) await list.refresh();
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <HuvelaRegion :query="list">
      <template #default="{ data }">
        <ul class="grid gap-4 @3xl:grid-cols-2">
          <li
            v-for="item in rows(data)"
            :key="item.id"
          >
            <UCard>
              <ImansSectionHeader :title="labelOf(item.viewId)" />
              <p class="text-sm text-muted">
                {{ t(`${copy}.cadences.${item.cadence}`) }} · {{ t(`${copy}.states.${item.state}`) }}
                <template v-if="item.pauseReason">
                  · {{ t(`${copy}.reasons.${item.pauseReason}`) }}
                </template>
              </p>
              <p v-if="item.lastRun">
                {{ t(`${copy}.last_run`, { date: item.lastRun }) }}
              </p>
              <UButton
                v-if="isAlert"
                variant="link"
                :to="`/huvela/insights/alerts/${item.id}`"
              >
                {{ t(`${alertCopy}.details`) }}
              </UButton>
              <UButton
                v-else-if="item.state === 'active'"
                variant="outline"
                :loading="pause.pending"
                @click="suspend(item)"
              >
                {{ t(`${copy}.pause`) }}
              </UButton>
            </UCard>
          </li>
        </ul>
        <div v-if="templates(data).length">
          <ImansSectionHeader :title="t(`${alertCopy}.templates`)" />
          <ul>
            <li
              v-for="item in templates(data)"
              :key="item.code"
            >
              {{ t(`${alertCopy}.template.${item.code}`) }} · {{ t(`${alertCopy}.inactive`) }}
            </li>
          </ul>
        </div>
      </template>
    </HuvelaRegion>
    <UCard>
      <ImansSectionHeader :title="t(`${isAlert ? alertCopy : copy}.create`)" />
      <form
        class="grid gap-4 @3xl:grid-cols-2"
        @submit.prevent="create"
      >
        <UFormField :label="t(`${copy}.view`)">
          <USelect
            v-model="viewId"
            :items="selectedViews.map((item) => ({ value: item.id, label: item.title }))"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t(`${copy}.cadence`)">
          <USelect
            v-model="cadence"
            :items="cadenceItems"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t(`${copy}.recipients`)">
          <UInput
            v-model="recipients"
            class="w-full"
          />
        </UFormField>
        <template v-if="isAlert">
          <UFormField :label="t(`${alertCopy}.comparison`)">
            <USelect
              v-model="comparison"
              :items="comparisonItems"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t(`${alertCopy}.threshold`)">
            <UInput
              v-model.number="threshold"
              type="number"
              step="any"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t(`${alertCopy}.coordinates`)">
            <UInput
              v-model="coordinates"
              class="w-full"
            />
          </UFormField>
          <UCheckbox
            v-model="openTask"
            :label="t(`${alertCopy}.open_task`)"
          />
        </template>
        <div>
          <UButton
            type="submit"
            :disabled="!viewId || !recipients.trim() || isAlert && !Number.isFinite(threshold)"
            :loading="save.pending"
          >
            {{ t(`${isAlert ? alertCopy : copy}.create`) }}
          </UButton>
        </div>
      </form>
    </UCard>
  </div>
</template>
