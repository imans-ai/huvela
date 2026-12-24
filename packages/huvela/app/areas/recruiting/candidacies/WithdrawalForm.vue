<script setup lang="ts">
/**
 * Records that the candidate withdrew: how they said so (by phone, by message, in person) and,
 * optionally, which of the candidate's reasons it was and a note. The Candidacy closes as withdrawn
 * on the candidate's initiative, in the shape the candidate's own action will have once Guests
 * exist.
 */
import { computed, ref, watch } from 'vue';
import { useCandidacyCommands } from './queries';
import { type CloseReasonChoice, WITHDRAWAL_MEANS } from './types';

/** The choice "the candidate gave no reason" (a select item cannot be empty). */
const NO_REASON = 'none';

const props = defineProps<{ candidacyId: string; version: number; closeReasons: readonly CloseReasonChoice[] }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'recruiting-withdrawal-form';
const means = ref<(typeof WITHDRAWAL_MEANS)[number]>('phone');
const reasonId = ref<string>(NO_REASON);
const note = ref('');
const formError = ref<string | null>(null);
const commands = useCandidacyCommands(() => props.candidacyId);

const meansItems = computed(() => WITHDRAWAL_MEANS.map(value => ({ value, label: t(`huvela.recruiting.messages.channels.${value}`) })));
const reasonItems = computed(() => [
  { value: NO_REASON, label: t('huvela.recruiting.candidacies.withdrawal.no_reason') },
  ...props.closeReasons.filter(item => item.outcome === 'withdrawn').map(item => ({ value: item.id, label: item.name ?? t(`huvela.recruiting.configuration.close_reasons.${item.code}`) })),
]);

watch(open, (opened) => {
  if (!opened) return;
  means.value = 'phone';
  reasonId.value = NO_REASON;
  note.value = '';
  formError.value = null;
});

async function onSubmit() {
  const saved = await commands.withdraw.run({ means: means.value, reasonId: reasonId.value === NO_REASON ? null : reasonId.value, note: note.value.trim() || null }, { expectedVersion: props.version });
  if (!saved) {
    formError.value = commands.withdraw.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.recruiting.candidacies.withdrawal.title')"
    :form-id="formId"
    :submit-label="t('huvela.recruiting.candidacies.withdrawal.submit')"
    :loading="commands.withdraw.pending"
    :dirty="note.trim() !== ''"
  >
    <template #intro>
      {{ t('huvela.recruiting.candidacies.withdrawal.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="means"
        :label="t('huvela.recruiting.candidacies.withdrawal.means')"
        required
      >
        <USelect
          v-model="means"
          class="w-full"
          :items="meansItems"
        />
      </UFormField>
      <UFormField
        name="reasonId"
        :label="t('huvela.recruiting.candidacies.fields.close_reason')"
      >
        <USelect
          v-model="reasonId"
          class="w-full"
          :items="reasonItems"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.recruiting.candidacies.fields.close_note')"
      >
        <UTextarea
          v-model="note"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
