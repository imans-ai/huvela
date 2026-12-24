<script setup lang="ts">
/**
 * A moderator's decision on a case: the outcomes this moderator may take now (a first decision, or,
 * on an appeal, uphold or reverse), and the reason, which a removal shows in place and to the
 * author and which every hiding and appeal decision needs.
 */
import { computed, ref, watch } from 'vue';
import { useCaseCommands } from './queries';
import type { CaseView, Outcome } from './types';

const props = defineProps<{ view: CaseView }>();
const emit = defineEmits<{ decided: [] }>();
const open = defineModel<boolean>('open', { default: false });
const { t } = useI18n();
const formId = 'intranet-decision-form';
const commands = useCaseCommands(() => props.view.id);
const outcome = ref<Outcome | undefined>(undefined);
const reason = ref('');
const formError = ref<string | null>(null);

watch(open, (opened) => {
  if (!opened) return;
  outcome.value = undefined;
  reason.value = '';
  formError.value = null;
});

const items = computed(() => props.view.outcomes.map(value => ({
  value,
  label: t(`huvela.intranet.moderation.outcomes.${value}`),
  description: t(`huvela.intranet.moderation.outcome_help.${value}`),
})));
const needsReason = computed(() => outcome.value === 'remove' || outcome.value === 'hide' || props.view.state === 'appealed');

async function onSubmit() {
  formError.value = null;
  if (outcome.value === undefined) {
    formError.value = t('huvela.intranet.moderation.decision.outcome_required');
    return;
  }
  const done = await commands.decide.run({ outcome: outcome.value, reason: reason.value.trim() || null }, { expectedVersion: props.view.version });
  if (!done) {
    formError.value = commands.decide.message ?? null;
    return;
  }
  open.value = false;
  emit('decided');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="view.state === 'appealed' ? t('huvela.intranet.moderation.decision.appeal_title') : t('huvela.intranet.moderation.decision.title')"
    :form-id="formId"
    :submit-label="t('huvela.intranet.moderation.decision.submit')"
    :loading="commands.decide.pending"
    :dirty="outcome !== undefined"
  >
    <template #intro>
      {{ t('huvela.intranet.moderation.decision.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <ImansFormError
        v-if="formError"
        :message="formError"
      />
      <UFormField
        name="outcome"
        :label="t('huvela.intranet.moderation.decision.outcome')"
        required
      >
        <URadioGroup
          v-model="outcome"
          :items="items"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.intranet.moderation.decision.reason')"
        :description="t('huvela.intranet.moderation.decision.reason_help')"
        :required="needsReason"
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :maxlength="1000"
          :rows="3"
        />
      </UFormField>
    </form>
  </ImansFormSlideover>
</template>
