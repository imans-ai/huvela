<script setup lang="ts">
/**
 * Moves a Candidacy to another stage of its Opening, or closes it with a reason. A drop on the
 * board opens this form prefilled with the stage the card was dropped on; it never moves anything
 * by itself. The form says before the commit when a move goes backward or skips a stage, and shows
 * the server's refusal (a closed Candidacy, the offer stage without a Decision, a filled Opening)
 * when the guards refuse it.
 */
import { computed, ref, watch } from 'vue';
import { moveWarning } from './pipeline';
import { useCandidacyCommands } from './queries';
import type { CandidacyResult, CloseReasonChoice } from './types';

/** The target that closes the Candidacy instead of moving it (a select item cannot be empty). */
const CLOSE = 'close';

const props = defineProps<{
  candidacy: { readonly id: string; readonly version: number; readonly stageId: string; readonly label: string } | null;
  stages: readonly { readonly id: string; readonly name: string }[];
  closeReasons: readonly CloseReasonChoice[];
  /** The stage the card was dropped on, `close`, or `null` to choose. */
  target?: string | null;
}>();
const emit = defineEmits<{ saved: [result: CandidacyResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'recruiting-move-form';
const destination = ref('');
const reason = ref('');
const reasonId = ref('');
const note = ref('');
const formError = ref<string | null>(null);
const commands = useCandidacyCommands(() => props.candidacy?.id ?? '');

const closing = computed(() => destination.value === CLOSE);
const targetItems = computed(() => [
  ...props.stages.filter(stage => stage.id !== props.candidacy?.stageId).map(stage => ({ value: stage.id, label: stage.name })),
  { value: CLOSE, label: t('huvela.recruiting.candidacies.move.close_target') },
]);
/** Close reasons other than the hire, which only an accepted offer or a past hire writes. */
const reasonItems = computed(() => props.closeReasons
  .filter(item => item.outcome !== 'hired')
  .map(item => ({ value: item.id, label: item.name ?? t(`huvela.recruiting.configuration.close_reasons.${item.code}`), description: t(`huvela.recruiting.configuration.reason_classes.${item.reasonClass}`) })));
const chosenReason = computed(() => props.closeReasons.find(item => item.id === reasonId.value) ?? null);
const warning = computed(() => (props.candidacy && !closing.value && destination.value ? moveWarning(props.stages, props.candidacy.stageId, destination.value) : null));

watch(open, (opened) => {
  if (!opened) return;
  destination.value = props.target ?? '';
  reason.value = '';
  reasonId.value = '';
  note.value = '';
  formError.value = null;
});

async function onSubmit() {
  if (!props.candidacy) return;
  formError.value = null;
  const options = { expectedVersion: props.candidacy.version };
  const saved = closing.value
    ? await commands.close.run({ reasonId: reasonId.value, note: note.value.trim() || null }, options)
    : await commands.move.run({ stageId: destination.value, reason: reason.value.trim() || null }, options);
  if (!saved) {
    formError.value = (closing.value ? commands.close.message : commands.move.message) ?? null;
    return;
  }
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.recruiting.candidacies.move.title', { candidate: candidacy?.label ?? '' })"
    :form-id="formId"
    :submit-label="closing ? t('huvela.recruiting.candidacies.move.submit_close') : t('huvela.recruiting.candidacies.move.submit')"
    :loading="commands.move.pending || commands.close.pending"
    :dirty="destination !== ''"
  >
    <template #intro>
      {{ t('huvela.recruiting.candidacies.move.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="stageId"
        :label="t('huvela.recruiting.candidacies.move.target')"
        required
      >
        <USelect
          v-model="destination"
          class="w-full"
          :items="targetItems"
        />
      </UFormField>
      <UAlert
        v-if="warning"
        icon="i-lucide-triangle-alert"
        color="warning"
        variant="subtle"
        :description="t(`huvela.recruiting.candidacies.move.warnings.${warning}`)"
      />
      <template v-if="closing">
        <UFormField
          name="reasonId"
          :label="t('huvela.recruiting.candidacies.fields.close_reason')"
          required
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
          :description="t('huvela.recruiting.candidacies.move.note_help')"
          :required="chosenReason?.requiresNote ?? false"
        >
          <UTextarea
            v-model="note"
            class="w-full"
            :rows="3"
          />
        </UFormField>
      </template>
      <UFormField
        v-else
        name="reason"
        :label="t('huvela.recruiting.candidacies.move.reason')"
        :description="t('huvela.recruiting.candidacies.move.reason_help')"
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
