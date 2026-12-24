<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { DecisionRight, OpeningDetail } from './types';

const props = defineProps<{ opening: OpeningDetail }>();
const emit = defineEmits<{ saved: [] }>();
const { t } = useI18n();
const key = 'huvela.recruiting.evaluation_policy';
const base = '/api/huvela/ui/recruiting';
const endpoint = (action: string) => `${base}/openings/${encodeURIComponent(props.opening.id)}/${action}`;
const rights = ['hiring_manager', 'lead_recruiter', 'both'] as const;
const right = ref<DecisionRight>(props.opening.decisionRight);
watch(() => props.opening.decisionRight, (value) => {
  right.value = value;
});
const policy = useHuvelaCommand<{ decisionRight: DecisionRight }, { version: number }>('POST', () => endpoint('decision-right'));
const bind = useHuvelaCommand<{ stageId: string; kitVersionId: string; criteria: { questionId: string; criterionId: string }[] }, { version: number }>('POST', () => endpoint('stage-kit'));

interface Kit { versionId: string; name: string; latest: number; publication: { pack: string } | null; questions: readonly { id: string; kind: string; text: string }[] }
const kits = useHuvelaQuery<Kit[]>(`${base}/interview-kits`, { query: { activeOnly: true }, isEmpty: rows => rows.length === 0 });
const stageId = ref<string>();
const kitVersionId = ref<string>();
const mapping = ref<Record<string, string>>({});
const stage = computed(() => props.opening.stages.find(item => item.id === stageId.value));
const rated = computed(() => kits.data?.find(item => item.versionId === kitVersionId.value)?.questions.filter(item => item.kind === 'rating') ?? []);
watch([stageId, kitVersionId], () => {
  const previous = stage.value?.kitBinding;
  mapping.value = previous?.kitVersionId === kitVersionId.value && previous
    ? Object.fromEntries(previous.criteria.map(item => [item.questionId, item.criterionId]))
    : {};
});
const mapped = computed(() => rated.value.length > 0 && rated.value.every(item => props.opening.criteria.some(criterion => criterion.id === mapping.value[item.id])));

async function saveRight() {
  if (await policy.run({ decisionRight: right.value }, { expectedVersion: props.opening.version })) emit('saved');
}

async function saveBinding() {
  if (!stageId.value || !kitVersionId.value || !mapped.value) return;
  const criteria = rated.value.map(item => ({ questionId: item.id, criterionId: mapping.value[item.id]! }));
  if (await bind.run({ stageId: stageId.value, kitVersionId: kitVersionId.value, criteria }, { expectedVersion: props.opening.version })) emit('saved');
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader :title="t(`${key}.title`)" />
    <form
      class="flex flex-col gap-2"
      @submit.prevent="saveRight"
    >
      <UFormField
        :label="t(`${key}.right`)"
        :description="t(`${key}.right_help`)"
      >
        <USelect
          v-model="right"
          :items="rights.map((value) => ({ value, label: t(`${key}.${value}`) }))"
        />
      </UFormField>
      <ImansFormError :message="policy.message" />
      <UButton
        type="submit"
        class="self-start"
        :label="t(`${key}.save_right`)"
        :loading="policy.pending"
        :disabled="right === opening.decisionRight"
      />
    </form>
    <HuvelaRegion :query="kits">
      <template #default="{ data }">
        <form
          class="flex flex-col gap-2"
          @submit.prevent="saveBinding"
        >
          <UFormField
            :label="t(`${key}.stage`)"
            :description="t(`${key}.binding_help`)"
          >
            <USelect
              v-model="stageId"
              :items="opening.stages.map((item) => ({ value: item.id, label: item.name }))"
            />
          </UFormField>
          <UFormField :label="t(`${key}.kit_version`)">
            <USelect
              v-model="kitVersionId"
              :items="data.filter((item) => item.publication).map((item) => ({ value: item.versionId, label: `${item.name} · ${t('huvela.recruiting.evaluation.kitVersion', { number: item.latest })}` }))"
            />
          </UFormField>
          <UFormField
            v-for="item in rated"
            :key="item.id"
            :label="item.text"
            :description="t(`${key}.criterion`)"
          >
            <USelect
              v-model="mapping[item.id]"
              :items="opening.criteria.map((row) => ({ value: row.id, label: row.name }))"
            />
          </UFormField>
          <ImansFormError :message="bind.message" />
          <UButton
            type="submit"
            class="self-start"
            :label="t(`${key}.bind`)"
            :loading="bind.pending"
            :disabled="!stageId || !kitVersionId || !mapped"
          />
        </form>
      </template>
    </HuvelaRegion>
  </section>
</template>
