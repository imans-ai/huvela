<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { CLIMATE_API, useClimateCommand } from '../surveys/queries';

interface Trigger { key: string; labelKey: string }
interface Series { id: string; state: 'active' | 'paused'; version: number; triggerKey: string; labelKey: string | null }

const props = defineProps<{ surveyId: string; canManage: boolean; template: string | null }>();
const { t } = useI18n();
const toast = useToast();
const rows = useHuvelaQuery<readonly Series[]>(() => `${CLIMATE_API}/surveys/${props.surveyId}/journey-series`);
const triggers = useHuvelaQuery<readonly Trigger[]>(`${CLIMATE_API}/journey-triggers`);
const options = computed(() => (triggers.data ?? []).map(item => ({ value: item.key, label: t(item.labelKey) })));
const selected = ref(props.template === 'exit' ? 'journeys.exit' : 'people.hired');
const save = useClimateCommand<{ surveyId: string; triggerKey: string; seriesId?: string }, { id: string }>('POST', 'journey-series');
const pausing = ref('');
const pause = useClimateCommand<Record<string, never>, Series>('POST', () => `series/${pausing.value}/pause`);

async function activate(item?: Series) {
  const result = await save.run({ surveyId: props.surveyId, triggerKey: item?.triggerKey ?? selected.value, seriesId: item?.id },
    item ? { expectedVersion: item.version } : undefined);
  if (!result && save.message) toast.add({ title: save.message, color: 'error' });
  await rows.refresh();
}

async function toggle(item: Series) {
  if (item.state === 'paused') return activate(item);
  pausing.value = item.id;
  const result = await pause.run({}, { expectedVersion: item.version });
  if (!result && pause.message) toast.add({ title: pause.message, color: 'error' });
  await rows.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t('huvela.climate.journeys.series')"
      :level="2"
    />
    <HuvelaRegion :query="rows">
      <template #default="{ data }">
        <ul class="flex flex-col gap-2">
          <li
            v-for="item in data"
            :key="item.id"
            class="flex flex-wrap items-center gap-3"
          >
            <span>{{ item.labelKey ? t(item.labelKey) : t('huvela.climate.journeys.series') }} · {{ t(`huvela.climate.rounds.series.states.${item.state}`) }}</span>
            <UButton
              :to="`/huvela/climate/series/${item.id}`"
              :label="t('huvela.climate.journeys.releases')"
              variant="ghost"
            />
            <UButton
              v-if="canManage"
              :label="t(`huvela.climate.rounds.series.${item.state === 'active' ? 'pause' : 'resume'}`)"
              :loading="save.pending || pause.pending"
              variant="outline"
              @click="toggle(item)"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <div
      v-if="canManage && options.length"
      class="flex flex-wrap items-end gap-3"
    >
      <UFormField :label="t('huvela.climate.journeys.trigger')">
        <USelect
          v-model="selected"
          :items="options"
        />
      </UFormField>
      <UButton
        :label="t('huvela.climate.rounds.series.create')"
        :loading="save.pending"
        @click="activate()"
      />
    </div>
  </section>
</template>
