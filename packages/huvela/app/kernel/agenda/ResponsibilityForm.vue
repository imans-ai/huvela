<script setup lang="ts">
/**
 * Sets who answers for a family at a Legal Entity from a date, in a slideover on the pattern of the
 * structure module's `LegalEntityForm`. The cell's version is sent, so a change made meanwhile is a
 * conflict, not a silent overwrite.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../screens';
import HolderFields from './HolderFields.vue';
import {
  HOLDER_KINDS, type ResponsibilitiesView, type ResponsibilityRow, responsibilityFormInput, responsibilityFormSchema, responsibilityFormState,
} from './types';

const props = defineProps<{ legalEntityId: string; row: ResponsibilityRow | null; today: string }>();
const emit = defineEmits<{ saved: [view: ResponsibilitiesView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const form = useImansForm(responsibilityFormSchema, responsibilityFormState(props.row, props.today));

watch(open, (opened) => {
  if (opened) form.reset(responsibilityFormState(props.row, props.today));
});

const kindItems = computed(() => HOLDER_KINDS.map(kind => ({ value: kind, label: t(`huvela.agenda.holder.kinds.${kind}`) })));

type Body = ReturnType<typeof responsibilityFormInput>;
const save = useHuvelaCommand<Body, ResponsibilitiesView>('POST', '/api/huvela/ui/agenda/responsibilities');

async function onSubmit() {
  if (!props.row) return;
  const saved = await save.run(responsibilityFormInput(form.state, { legalEntityId: props.legalEntityId, family: props.row.family }), { expectedVersion: props.row.version });
  if (!saved) {
    const message = save.message ?? '';
    const named = save.fields.filter(field => field in form.state);
    form.clearErrors();
    if (named.length > 0) form.setServerErrors(Object.fromEntries(named.map(field => [field, message])));
    else form.formError.value = message;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.agenda.settings.matrix.form_title')"
    :form-id="form.id"
    :submit-label="t('huvela.agenda.settings.save')"
    :loading="save.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ row ? t('huvela.agenda.settings.matrix.form_intro', { family: t(row.labelKey) }) : '' }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="kind"
        :label="t('huvela.agenda.holder.kind')"
        required
      >
        <URadioGroup
          v-model="form.state.kind"
          :items="kindItems"
        />
      </UFormField>
      <HolderFields
        v-model:profile="form.state.profile"
        v-model:person-id="form.state.personId"
        v-model:external="form.state.external"
        :kind="form.state.kind"
      />
      <UFormField
        name="from"
        :label="t('huvela.agenda.settings.matrix.from')"
        :description="t('huvela.agenda.settings.matrix.from_help')"
        required
      >
        <UInput
          v-model="form.state.from"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.agenda.settings.matrix.reason')"
      >
        <UInput
          v-model="form.state.reason"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
