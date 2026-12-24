<script setup lang="ts">
import { z } from 'zod';
import { useHuvelaCommand } from '../../../kernel/screens';
import HealthQueue from '../HealthQueue.vue';
import type { HealthQueue as Queue, QueueRow } from '../queue';

const props = defineProps<{ queue: Queue }>();
const { t } = useI18n();
const key = 'huvela.occupational_health.plan_action';
const selected = ref<QueueRow>();
const open = ref(false);
const state = reactive({ choice: '', compatibleWork: false });
const schema = z.object({ choice: z.string().refine(value => choices.value.some(choice => choice.value === value)), compatibleWork: z.boolean() });
type Input = { version: number } & (
  { action: 'advance'; planId: string; state: 'agreed' | 'monitoring'; compatibleWork?: boolean }
  | { action: 'close'; planId: string; reason: 'completed' | 'reassigned' | 'cancelled' }
  | { action: 'answer'; reviewId: string; answer: 'upheld' | 'reconsider' | 'exam_requested' }
);
const command = useHuvelaCommand<Input, { id: string }>('PATCH', '/api/huvela/ui/occupational-health/adaptation');
const choices = computed(() => {
  const row = selected.value;
  if (!row) return [];
  const values = row.type === 'review'
    ? row.canAnswer ? ['upheld', 'reconsider', ...(row.restrictionReview ? ['exam_requested'] : [])] : []
    : row.state === 'closed' ? [] : [...(row.state === 'open' ? ['agreed'] : row.state === 'agreed' ? ['monitoring'] : []), 'completed', 'reassigned', 'cancelled'];
  return values.map(value => ({ value, label: t(`${key}.${value}`) }));
});
function edit(row: QueueRow) {
  selected.value = row;
  state.choice = '';
  state.compatibleWork = false;
  open.value = true;
}
async function submit() {
  const row = selected.value;
  if (!row?.version) return;
  const { choice } = state;
  const version = row.version;
  let input: Input;
  if (choice === 'agreed' || choice === 'monitoring') input = { action: 'advance', planId: row.id, version, state: choice, ...(choice === 'agreed' ? { compatibleWork: state.compatibleWork } : {}) };
  else if (choice === 'upheld' || choice === 'reconsider' || choice === 'exam_requested') input = { action: 'answer', reviewId: row.id, version, answer: choice };
  else if (choice === 'completed' || choice === 'reassigned' || choice === 'cancelled') input = { action: 'close', planId: row.id, version, reason: choice };
  else return;
  if (!await command.run(input)) return;
  open.value = false;
  await props.queue.query.refresh();
}
</script>

<template>
  <HealthQueue
    :queue="queue"
    icon="i-lucide-accessibility"
    :title="t('huvela.occupational_health.nav.adaptation')"
    :description="t('huvela.occupational_health.worklist.empty_adaptation')"
  >
    <template #action="{ row }">
      <div class="flex flex-wrap gap-2">
        <UButton
          size="sm"
          variant="outline"
          :label="t(`${key}.details`)"
          @click="edit(row)"
        />
        <UButton
          v-if="row.type !== 'review'"
          size="sm"
          variant="outline"
          :to="`/huvela/health/adaptation/${row.id}`"
          :label="t(`${key}.accommodations`)"
        />
      </div>
    </template>
  </HealthQueue>
  <ImansFormSlideover
    v-model:open="open"
    :title="selected?.name ?? t(`${key}.details`)"
    form-id="adaptation-plan-action"
    :loading="command.pending"
    :submit-disabled="!choices.length"
  >
    <UForm
      id="adaptation-plan-action"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="submit"
    >
      <p
        v-if="selected?.statement"
        class="whitespace-pre-wrap"
      >
        {{ selected.statement }}
      </p>
      <p v-if="selected">
        {{ t(`huvela.occupational_health.worklist.${selected.state}`) }}
      </p>
      <p v-if="selected?.answer">
        {{ t(`${key}.${selected.answer}`) }}
      </p>
      <UFormField
        v-if="choices.length"
        name="choice"
        :label="t(`${key}.choice`)"
        required
      >
        <USelect
          v-model="state.choice"
          :items="choices"
          class="w-full"
        />
      </UFormField>
      <UCheckbox
        v-if="state.choice === 'agreed'"
        v-model="state.compatibleWork"
        :label="t(`${key}.compatible`)"
      />
      <ImansFormError :message="command.message" />
    </UForm>
  </ImansFormSlideover>
</template>
