<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { type Answer, useScorecardActions, useScorecardForm } from './queries';

const props = defineProps<{ id: string }>();
const { t } = useI18n();
const key = 'huvela.recruiting.evaluation';
const query = useScorecardForm(() => props.id);
const { draft, submit } = useScorecardActions(() => props.id);
const step = ref(0);
const draftVersion = ref(0);
const saved = ref(false);
const answers = ref<Record<string, Answer>>({});
const means = ref<'paper' | 'phone' | 'in_person'>('paper');
const note = ref('');

watch(() => query.data, (data) => {
  answers.value = { ...data?.draft?.answers };
  draftVersion.value = data?.draft?.version ?? 0;
  step.value = 0;
  saved.value = false;
}, { immediate: true });

const steps = computed(() => [...query.data?.kit.questions ?? [],
  { id: 'recommendation', text: t(`${key}.recommendation`), kind: 'recommendation', anchors: null },
  { id: 'comment', text: t(`${key}.comment`), kind: 'text', anchors: null },
]);
const question = computed(() => steps.value[step.value]);
const recommendations = ['strong_no', 'no', 'yes', 'strong_yes'];
const busy = computed(() => draft.pending || submit.pending);
const canAdvance = computed(() => {
  const item = question.value;
  if (!item || item.kind === 'text') return true;
  const value = answers.value[item.id];
  return value !== undefined && value !== null && value !== '';
});

function answer(id: string, value: Answer) {
  answers.value[id] = value;
  saved.value = false;
}

async function save() {
  const result = await draft.run({ answers: answers.value, draftVersion: draftVersion.value });
  if (!result) return;
  draftVersion.value = result.draftVersion;
  saved.value = true;
}

async function send() {
  if (await submit.run({ answers: answers.value, ...(query.data?.mode === 'on_behalf' ? { onBehalf: { means: means.value, note: note.value } } : {}) })) {
    await query.refresh();
  }
}
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <section class="flex flex-col gap-4">
        <ImansSectionHeader
          :title="data.kit.name"
          :description="data.candidate.name ?? t(`${key}.candidate`, { number: data.candidate.number })"
        />
        <p v-if="!data.open">
          {{ t(`${key}.scorecardStates.${data.state}`) }}
        </p>
        <template v-else>
          <p
            v-if="data.kit.guidance"
            class="whitespace-pre-line text-muted"
          >
            {{ data.kit.guidance }}
          </p>
          <p v-if="data.mode === 'on_behalf'">
            {{ t(`${key}.onBehalf`, { name: data.evaluator.name ?? '—' }) }}
          </p>
          <p
            class="text-sm text-muted"
            aria-live="polite"
          >
            {{ t(`${key}.progress`, { current: step + 1, total: steps.length }) }}
          </p>
          <UFormField
            v-if="question"
            :key="question.id"
            :label="question.text"
            :description="question.anchors ?? undefined"
          >
            <URadioGroup
              v-if="question.kind === 'rating'"
              :model-value="typeof answers[question.id] === 'number' ? String(answers[question.id]) : answers[question.id] === 'not_applicable' ? 'not_applicable' : undefined"
              :items="[1, 2, 3, 4].map((point) => ({ value: String(point), label: String(point) })).concat({ value: 'not_applicable', label: t(`${key}.notObserved`) })"
              :disabled="busy"
              @update:model-value="answer(question.id, $event === 'not_applicable' ? $event : Number($event))"
            />
            <URadioGroup
              v-else-if="question.kind === 'recommendation'"
              :model-value="String(answers[question.id] ?? '')"
              :items="recommendations.map((value) => ({ value, label: t(`${key}.recommendations.${value}`) }))"
              :disabled="busy"
              @update:model-value="answer(question.id, String($event))"
            />
            <UTextarea
              v-else
              :model-value="String(answers[question.id] ?? '')"
              :disabled="busy"
              class="w-full"
              @update:model-value="answer(question.id, String($event ?? ''))"
            />
          </UFormField>
          <template v-if="data.mode === 'on_behalf' && step === steps.length - 1">
            <UFormField :label="t(`${key}.meansLabel`)">
              <USelect
                v-model="means"
                :items="[{ value: 'paper' as const, label: t(`${key}.means.paper`) }, { value: 'phone' as const, label: t(`${key}.means.phone`) }, { value: 'in_person' as const, label: t(`${key}.means.in_person`) }]"
              />
            </UFormField>
            <UFormField :label="t(`${key}.recordingNote`)">
              <UTextarea
                v-model="note"
                :maxlength="1000"
                class="w-full"
              />
            </UFormField>
          </template>
          <ImansFormError :message="submit.message ?? draft.message" />
          <p
            v-if="saved"
            role="status"
          >
            {{ t(`${key}.draftSaved`) }}
          </p>
          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="step > 0"
              variant="outline"
              :disabled="busy"
              :label="t(`${key}.back`)"
              @click="step--"
            />
            <UButton
              v-if="data.mode === 'own'"
              variant="outline"
              :disabled="busy"
              :loading="draft.pending"
              :label="t(`${key}.saveDraft`)"
              @click="save"
            />
            <UButton
              v-if="step < steps.length - 1"
              :disabled="busy || !canAdvance"
              :label="t(`${key}.next`)"
              @click="step++"
            />
            <UButton
              v-else
              :loading="submit.pending"
              :disabled="busy || !answers.recommendation"
              :label="t(`${key}.submit`)"
              @click="send"
            />
          </div>
          <p
            v-if="step === steps.length - 1"
            class="text-sm text-muted"
          >
            {{ t(`${key}.finalNotice`) }}
          </p>
        </template>
      </section>
    </template>
  </HuvelaRegion>
</template>
