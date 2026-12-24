<script setup lang="ts">
/**
 * A Publishing Restriction on the author of a case: in the case's Space (at once) or in every Space
 * (in force once a second moderator confirms it), for 1 to 30 days, with a reason from the list
 * that the person is shown. Reading and required confirmations are untouched; it is not a
 * disciplinary record and feeds no other area.
 */
import { computed, ref, watch } from 'vue';
import { useRestrictionCommands } from './queries';
import { RESTRICTION_REASONS, type RestrictionReason } from './types';

const props = defineProps<{ personId: string; personName: string; space: { readonly id: string; readonly name: string }; caseId: string | null }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });
const { t } = useI18n();
const formId = 'intranet-restriction-form';
const commands = useRestrictionCommands();
const scope = ref<'space' | 'all'>('space');
const days = ref(7);
const reason = ref<RestrictionReason | undefined>(undefined);
const note = ref('');
const formError = ref<string | null>(null);

watch(open, (opened) => {
  if (!opened) return;
  scope.value = 'space';
  days.value = 7;
  reason.value = undefined;
  note.value = '';
  formError.value = null;
});

const scopeItems = computed(() => [
  { value: 'space' as const, label: t('huvela.intranet.moderation.restriction.this_space', { space: props.space.name }) },
  { value: 'all' as const, label: t('huvela.intranet.moderation.restriction.all_spaces'), description: t('huvela.intranet.moderation.restriction.all_spaces_help') },
]);
const reasonItems = computed(() => RESTRICTION_REASONS.map(value => ({ value, label: t(`huvela.intranet.moderation.restriction_reasons.${value}`) })));

async function onSubmit() {
  formError.value = null;
  if (reason.value === undefined) {
    formError.value = t('huvela.intranet.moderation.restriction.reason_required');
    return;
  }
  const done = await commands.restrict.run({
    personId: props.personId,
    spaceId: scope.value === 'space' ? props.space.id : null,
    days: days.value,
    reason: reason.value,
    note: note.value.trim() || null,
    caseId: props.caseId,
  });
  if (!done) {
    formError.value = commands.restrict.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.intranet.moderation.restriction.title')"
    :form-id="formId"
    :submit-label="t('huvela.intranet.moderation.restriction.submit')"
    :loading="commands.restrict.pending"
    :dirty="reason !== undefined"
  >
    <template #intro>
      {{ t('huvela.intranet.moderation.restriction.intro', { name: personName }) }}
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
        name="spaceId"
        :label="t('huvela.intranet.moderation.restriction.scope')"
        required
      >
        <URadioGroup
          v-model="scope"
          :items="scopeItems"
        />
      </UFormField>
      <UFormField
        name="days"
        :label="t('huvela.intranet.moderation.restriction.days')"
        :description="t('huvela.intranet.moderation.restriction.days_help')"
        required
      >
        <UInputNumber
          v-model="days"
          :min="1"
          :max="30"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.intranet.moderation.restriction.reason')"
        required
      >
        <USelect
          v-model="reason"
          class="w-full"
          :items="reasonItems"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.intranet.moderation.restriction.note')"
      >
        <UTextarea
          v-model="note"
          class="w-full"
          :maxlength="1000"
          :rows="3"
        />
      </UFormField>
    </form>
  </ImansFormSlideover>
</template>
