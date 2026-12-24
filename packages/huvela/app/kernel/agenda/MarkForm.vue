<script setup lang="ts">
/**
 * Marks an item of a non-authoritative source or of the Organization done (with a note or a link to
 * the proof) or waived (with a reason), in a slideover on the pattern of the structure module's
 * `LegalEntityForm`. An item an authoritative source owns is never offered: its owner completes it.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../screens';
import { type AgendaItemView, type MarkView, itemTitle, markFormInput, markFormSchema, markFormState } from './types';

const props = defineProps<{ item: AgendaItemView | null }>();
const emit = defineEmits<{ saved: [mark: MarkView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const form = useImansForm(markFormSchema, markFormState());
let idempotencyKey = `agenda:${globalThis.crypto.randomUUID()}`;

watch(open, (opened) => {
  if (!opened) return;
  form.reset(markFormState());
  idempotencyKey = `agenda:${globalThis.crypto.randomUUID()}`;
});

const completionItems = computed(() => [
  { value: 'done', label: t('huvela.agenda.marks.done') },
  { value: 'waived', label: t('huvela.agenda.marks.waived') },
]);

type Body = ReturnType<typeof markFormInput>;
const create = useHuvelaCommand<Body, MarkView>('POST', '/api/huvela/ui/agenda/marks');

async function onSubmit() {
  if (!props.item) return;
  const saved = await create.run(markFormInput(form.state, props.item, t('huvela.agenda.marks.link_default')), { idempotencyKey });
  if (!saved) {
    const message = create.message ?? '';
    const named = create.fields.filter(field => field in form.state);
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
    :title="t('huvela.agenda.marks.form_title')"
    :form-id="form.id"
    :submit-label="t('huvela.agenda.marks.save')"
    :loading="create.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ item ? itemTitle(item, t) : '' }}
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
        name="completion"
        :label="t('huvela.agenda.marks.completion')"
        required
      >
        <URadioGroup
          v-model="form.state.completion"
          :items="completionItems"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="form.state.completion === 'waived' ? t('huvela.agenda.marks.reason') : t('huvela.agenda.marks.note')"
        :description="form.state.completion === 'waived' ? t('huvela.agenda.marks.reason_help') : t('huvela.agenda.marks.note_help')"
        :required="form.state.completion === 'waived'"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <template v-if="form.state.completion === 'done'">
        <UFormField
          name="linkUrl"
          :label="t('huvela.agenda.marks.link_url')"
          :description="t('huvela.agenda.marks.link_help')"
        >
          <UInput
            v-model="form.state.linkUrl"
            type="url"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="linkLabel"
          :label="t('huvela.agenda.marks.link_label')"
        >
          <UInput
            v-model="form.state.linkLabel"
            class="w-full"
          />
        </UFormField>
      </template>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
