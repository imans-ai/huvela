<script setup lang="ts">
/**
 * Corrects the recognised service of a relationship, with a reason: the only way it changes after
 * the hire. The old value stays in the trail.
 */
import { ref, watch } from 'vue';
import { useCorrectChain } from './queries';
import type { ChainChapter } from './types';

const props = defineProps<{ chapter: ChainChapter | null }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.people.relationships_chains';
const formId = 'relationships-chains-correction';
const recognised = ref('');
const reason = ref('');
const formError = ref<string | null>(null);

watch(open, (opened) => {
  if (!opened) return;
  recognised.value = props.chapter?.recognisedServiceFrom ?? '';
  reason.value = '';
  formError.value = null;
});

const correct = useCorrectChain(() => props.chapter?.relationshipId ?? '');

async function onSubmit() {
  const version = props.chapter?.version;
  if (version === undefined) return;
  const saved = await correct.run({ recognisedServiceFrom: recognised.value || null, reason: reason.value.trim() }, { expectedVersion: version });
  if (!saved) {
    formError.value = correct.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.forms.correct.title`)"
    :form-id="formId"
    :submit-label="t(`${KEY}.forms.correct.submit`)"
    :loading="correct.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t(`${KEY}.forms.correct.intro`) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="recognisedServiceFrom"
        :label="t(`${KEY}.fields.recognised_service_from`)"
        :description="t(`${KEY}.fields.recognised_service_help`)"
      >
        <UInput
          v-model="recognised"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t(`${KEY}.fields.why`)"
        required
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
