<script setup lang="ts">
/**
 * Adds or edits a close reason. A new reason needs a code, a name, an outcome and a class that fit
 * (a reason about the person rejects, the candidate's own reason withdraws); once created only its
 * name, whether it asks for a note and whether it is offered change. A starter reason keeps its
 * built-in name until the Organization names it.
 */
import { computed, ref, watch } from 'vue';
import { newIdempotencyKey, reasonName, useConfigurationCommands } from './queries';
import { CLOSE_OUTCOMES, type CloseOutcome, type CloseReason, REASON_CLASSES, type ReasonClass } from './types';

const props = withDefaults(defineProps<{ reason?: CloseReason | null }>(), { reason: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'recruiting-close-reason-form';
const formError = ref<string | null>(null);
const code = ref('');
const name = ref('');
const outcome = ref<CloseOutcome>('rejected');
const reasonClass = ref<ReasonClass>('person');
const requiresNote = ref(false);
const active = ref(true);
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  code.value = props.reason?.code ?? '';
  name.value = props.reason ? reasonName(props.reason, t) : '';
  outcome.value = props.reason?.outcome ?? 'rejected';
  reasonClass.value = props.reason?.reasonClass ?? 'person';
  requiresNote.value = props.reason?.requiresNote ?? false;
  active.value = props.reason?.active ?? true;
  formError.value = null;
  idempotencyKey = newIdempotencyKey();
});

const outcomeItems = computed(() => CLOSE_OUTCOMES.map(value => ({ value, label: t(`huvela.recruiting.configuration.outcomes.${value}`) })));
const classItems = computed(() => REASON_CLASSES.map(value => ({ value, label: t(`huvela.recruiting.configuration.reason_classes.${value}`) })));
const { saveCloseReason } = useConfigurationCommands();

async function onSubmit() {
  const typed = name.value.trim();
  const saved = props.reason
    ? await saveCloseReason.run({
        id: props.reason.id,
        name: props.reason.name === null && typed === reasonName(props.reason, t) ? null : typed,
        requiresNote: requiresNote.value,
        active: active.value,
      }, { expectedVersion: props.reason.version })
    : await saveCloseReason.run({
        code: code.value.trim(),
        name: typed,
        outcome: outcome.value,
        reasonClass: reasonClass.value,
        requiresNote: requiresNote.value,
        active: active.value,
      }, { idempotencyKey });
  if (!saved) {
    formError.value = saveCloseReason.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="reason ? t('huvela.recruiting.configuration.reason_form.edit_title') : t('huvela.recruiting.configuration.reason_form.create_title')"
    :form-id="formId"
    :submit-label="reason ? t('huvela.recruiting.configuration.form.save') : t('huvela.recruiting.configuration.form.create')"
    :loading="saveCloseReason.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.recruiting.configuration.reason_form.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        v-if="!reason"
        name="code"
        :label="t('huvela.recruiting.configuration.fields.code')"
        :description="t('huvela.recruiting.configuration.reason_form.code_help')"
        required
      >
        <UInput
          v-model="code"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="name"
        :label="t('huvela.recruiting.configuration.fields.reason_name')"
        required
      >
        <UInput
          v-model="name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="outcome"
        :label="t('huvela.recruiting.configuration.fields.outcome')"
      >
        <USelect
          v-model="outcome"
          class="w-full"
          :items="outcomeItems"
          :disabled="Boolean(reason)"
        />
      </UFormField>
      <UFormField
        name="reasonClass"
        :label="t('huvela.recruiting.configuration.fields.reason_class')"
      >
        <USelect
          v-model="reasonClass"
          class="w-full"
          :items="classItems"
          :disabled="Boolean(reason)"
        />
      </UFormField>
      <UCheckbox
        v-model="requiresNote"
        :label="t('huvela.recruiting.configuration.fields.requires_note')"
      />
      <UCheckbox
        v-model="active"
        :label="t('huvela.recruiting.configuration.fields.reason_active')"
      />
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
