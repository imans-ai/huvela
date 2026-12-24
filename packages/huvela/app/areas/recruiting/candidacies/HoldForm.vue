<script setup lang="ts">
/**
 * Puts a Candidacy on hold: why, and optionally when to look at it again. A hold is a flag, not a
 * stage: the Candidacy stays where it is and its stage clock pauses until the hold is released.
 */
import { ref, watch } from 'vue';
import { useCandidacyCommands } from './queries';

const props = defineProps<{ candidacyId: string; version: number }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'recruiting-hold-form';
const reason = ref('');
const reviewOn = ref('');
const formError = ref<string | null>(null);
const commands = useCandidacyCommands(() => props.candidacyId);

watch(open, (opened) => {
  if (!opened) return;
  reason.value = '';
  reviewOn.value = '';
  formError.value = null;
});

async function onSubmit() {
  const saved = await commands.hold.run({ reason: reason.value.trim(), reviewOn: reviewOn.value || null }, { expectedVersion: props.version });
  if (!saved) {
    formError.value = commands.hold.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.recruiting.candidacies.hold.title')"
    :form-id="formId"
    :submit-label="t('huvela.recruiting.candidacies.hold.submit')"
    :loading="commands.hold.pending"
    :dirty="reason.trim() !== ''"
  >
    <template #intro>
      {{ t('huvela.recruiting.candidacies.hold.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="reason"
        :label="t('huvela.recruiting.candidacies.hold.reason')"
        required
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :rows="3"
          :maxlength="500"
        />
      </UFormField>
      <UFormField
        name="reviewOn"
        :label="t('huvela.recruiting.candidacies.hold.review_on')"
        :description="t('huvela.recruiting.candidacies.hold.review_on_help')"
      >
        <UInput
          v-model="reviewOn"
          class="w-full"
          type="date"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
