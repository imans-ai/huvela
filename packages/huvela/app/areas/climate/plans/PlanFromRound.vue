<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { useResultsText } from '../results/text';
import { localized } from '../surveys/model';
import { usePlanSources, useSaveClimatePlan } from './queries';

const props = defineProps<{ roundId: string }>();
const { t, locale } = useI18n();
const text = useResultsText();
const sources = usePlanSources(() => props.roundId);
const save = useSaveClimatePlan();
const open = ref(false);
const choice = ref<string>();
const fields = ['title', 'heard', 'objective', 'willDo'] as const;
const form = reactive({ title: '', heard: '', objective: '', willDo: '', dueOn: '', visibility: 'owners' as 'owners' | 'group' | 'organization' });
const choices = computed(() => (sources.data ?? []).flatMap(cell => cell.metrics.map(metric => ({
  value: JSON.stringify([cell.cellKey, metric.kind, metric.key]),
  label: `${text.groupText(cell.labels)} · ${metric.kind === 'theme' ? text.themeName(metric.key, [{ code: metric.key, name: Object.keys(metric.label).length ? metric.label : null }]) : localized(metric.label, locale.value)}`,
  cell, metric,
}))));
const selected = computed(() => choices.value.find(row => row.value === choice.value));
const visibility = computed(() => (['owners', 'group', 'organization'] as const)
  .filter(value => value !== 'group' || selected.value?.cell.group)
  .map(value => ({ value, label: t(`huvela.climatePlans.visibility.${value}`) })));

async function submit() {
  if (!selected.value) return;
  const { cell, metric } = selected.value;
  const saved = await save.run({ ...form, visibility: !cell.group && form.visibility === 'group' ? 'owners' : form.visibility,
    source: { roundId: props.roundId, cellKey: cell.cellKey, kind: metric.kind, key: metric.key } });
  if (!saved) return;
  open.value = false;
  await navigateTo(`/huvela/climate/plans/${saved.planId}`);
}
</script>

<template>
  <UButton
    v-if="choices.length"
    class="self-start"
    icon="i-lucide-list-plus"
    :label="t('huvela.climatePlans.create')"
    @click="open = true"
  />
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.climatePlans.create')"
    :form-id="`climate-plan-form-${roundId}`"
    :submit-label="t('huvela.climatePlans.save')"
    :loading="save.pending"
    :dirty="fields.some(field => form[field]) || !!form.dueOn"
  >
    <template #intro>
      {{ t('huvela.climatePlans.warning') }}
    </template>
    <form
      :id="`climate-plan-form-${roundId}`"
      class="flex flex-col gap-4"
      @submit.prevent="submit()"
    >
      <UFormField
        :label="t('huvela.climatePlans.source')"
        required
      >
        <USelectMenu
          v-model="choice"
          class="w-full"
          value-key="value"
          :items="choices"
        />
      </UFormField>
      <UFormField
        v-for="field in fields"
        :key="field"
        :label="t(`huvela.climatePlans.fields.${field}`)"
        required
      >
        <UInput
          v-if="field === 'title'"
          v-model="form[field]"
          class="w-full"
          :maxlength="200"
          required
        />
        <UTextarea
          v-else
          v-model="form[field]"
          class="w-full"
          :maxlength="2000"
          required
        />
      </UFormField>
      <UFormField
        :label="t('huvela.action_plans.fields.due_on')"
        required
      >
        <UInput
          v-model="form.dueOn"
          type="date"
          class="w-full"
          required
        />
      </UFormField>
      <UFormField :label="t('huvela.climatePlans.fields.visibility')">
        <USelect
          v-model="form.visibility"
          class="w-full"
          :items="visibility"
        />
      </UFormField>
      <ImansFormError :message="save.message" />
    </form>
  </ImansFormSlideover>
</template>
