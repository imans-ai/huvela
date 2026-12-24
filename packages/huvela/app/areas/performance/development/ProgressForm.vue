<script setup lang="ts">
/**
 * Records progress on an action of an active Development Plan: its state, and a note and a link as
 * evidence. The status of a kind another area contributes (a course in `learning`) is derived, so
 * for it only cancelling is offered.
 *
 * @example
 * <ProgressForm v-model:open="open" :action="action" @saved="refresh" />
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useActionProgress } from './queries';
import { ACTION_STATES, type ActionState, type ActionView } from './types';

const props = defineProps<{ action: ActionView }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const progress = useActionProgress(() => props.action.id);

interface ProgressFormState {
  state: ActionState;
  note: string;
  link: string;
}

const schema = z.object({
  state: z.enum(ACTION_STATES),
  note: z.string().max(4000),
  link: z.string().max(2000),
});

const initial = (): ProgressFormState => ({ state: props.action.state, note: props.action.note ?? '', link: props.action.link ?? '' });
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const stateItems = computed(() => ACTION_STATES
  .filter(state => props.action.progress === 'state' || state === 'cancelled' || state === props.action.state)
  .map(value => ({ value, label: t(`huvela.performance.development.action_states.${value}`) })));

async function onSubmit(): Promise<void> {
  const saved = await progress.run({
    state: form.state.state,
    note: form.state.note.trim() === '' ? null : form.state.note,
    link: form.state.link.trim() === '' ? null : form.state.link.trim(),
  }, { expectedVersion: props.action.version });
  if (!saved) {
    form.formError.value = progress.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.performance.development.progress.title', { title: props.action.title })"
    :form-id="form.id"
    :submit-label="t('huvela.performance.development.progress.submit')"
    :loading="progress.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ props.action.progress === 'cancel' ? t('huvela.performance.development.progress.intro_derived') : t('huvela.performance.development.progress.intro') }}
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
        name="state"
        :label="t('huvela.performance.development.progress.state')"
        required
      >
        <USelect
          v-model="form.state.state"
          class="w-full"
          :items="stateItems"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.performance.development.progress.note')"
        :description="t('huvela.performance.development.sensitive_warning')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
          autoresize
        />
      </UFormField>
      <UFormField
        name="link"
        :label="t('huvela.performance.development.progress.link')"
      >
        <UInput
          v-model="form.state.link"
          type="url"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
