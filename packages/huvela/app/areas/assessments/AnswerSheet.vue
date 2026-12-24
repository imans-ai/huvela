<script setup lang="ts">
/**
 * Answering an Application: the instrument's instructions and fixed disclaimer, then every
 * statement with the five points of its scale, one statement per block so it reads on a phone.
 * Answers are saved as a draft to resume on any device; sending scores them and opens the result.
 */
import { computed, reactive, ref, watch } from 'vue';
import { HuvelaRegion } from '../../kernel/screens';
import type { ApplicationToAnswer } from './model';
import { useApplicationToAnswer, useAssessmentAction } from './queries';

const props = defineProps<{ applicationId: string }>();
const emit = defineEmits<{ completed: [] }>();

const { t } = useI18n();
const toast = useToast();
const sheet = useApplicationToAnswer(() => props.applicationId);
const answers = reactive<Record<string, number>>({});
const draftVersion = ref(0);
const error = ref<string | null>(null);
const saveDraft = useAssessmentAction<{ answers: Record<string, number>; expectedVersion: number }, { draftVersion: number }>('PUT', () => `applications/${props.applicationId}/draft`);
const send = useAssessmentAction<{ answers: Record<string, number> }, { resultId: string }>('POST', () => `applications/${props.applicationId}/complete`);

watch(() => sheet.data, (data) => {
  if (!data) return;
  draftVersion.value = data.draft?.version ?? 0;
  for (const [item, value] of Object.entries(data.draft?.answers ?? {})) {
    if (typeof value === 'number') answers[item] = value;
  }
}, { immediate: true });

const scaleItems = (data: ApplicationToAnswer) => data.scale.map((label, index) => ({ value: index + 1, label }));
const answered = computed(() => Object.keys(answers).length);

function setAnswer(item: string, value: unknown): void {
  if (typeof value === 'number') answers[item] = value;
}

async function onSave(): Promise<void> {
  error.value = null;
  const saved = await saveDraft.run({ answers: { ...answers }, expectedVersion: draftVersion.value });
  if (!saved) {
    error.value = saveDraft.message ?? null;
    return;
  }
  draftVersion.value = saved.draftVersion;
  toast.add({ title: t('huvela.assessments.answer.saved'), color: 'success' });
}

async function onSend(data: ApplicationToAnswer): Promise<void> {
  error.value = null;
  if (answered.value < data.items.length) {
    error.value = t('huvela.assessments.answer.answer_all', { count: data.items.length - answered.value }, data.items.length - answered.value);
    return;
  }
  const done = await send.run({ answers: { ...answers } });
  if (!done) {
    error.value = send.message ?? null;
    return;
  }
  emit('completed');
}
</script>

<template>
  <HuvelaRegion :query="sheet">
    <template #default="{ data }">
      <div
        class="flex flex-col gap-6"
        :lang="data.locale"
      >
        <div class="flex flex-col gap-2">
          <p>{{ data.instructions }}</p>
          <p class="text-sm text-muted">
            {{ data.disclaimer }}
          </p>
          <p class="text-sm text-muted">
            {{ t('huvela.assessments.answer.progress', { answered, total: data.items.length }) }}
          </p>
        </div>
        <ol class="flex flex-col gap-4">
          <li
            v-for="(item, index) in data.items"
            :key="item.id"
            class="flex flex-col gap-3 rounded-md border border-default p-4"
          >
            <URadioGroup
              :model-value="answers[item.id]"
              :legend="t('huvela.assessments.answer.statement', { number: index + 1, text: item.text })"
              :items="scaleItems(data)"
              @update:model-value="value => setAnswer(item.id, value)"
            />
          </li>
        </ol>
        <ImansFormError :message="error" />
        <div class="flex flex-wrap gap-3">
          <UButton
            :label="t('huvela.assessments.answer.save')"
            icon="i-lucide-save"
            color="neutral"
            variant="outline"
            :loading="saveDraft.pending"
            @click="onSave"
          />
          <UButton
            :label="t('huvela.assessments.answer.send')"
            icon="i-lucide-send"
            color="primary"
            :loading="send.pending"
            @click="onSend(data)"
          />
        </div>
      </div>
    </template>
  </HuvelaRegion>
</template>
