<script setup lang="ts">
/**
 * Moves an open action's due date (the date it had first stays on the plan), or drops it with a
 * reason. Either changes its owner's Task with it.
 */
import { computed, ref, watch } from 'vue';
import { useTimeFormat } from '../time';
import { useActionCommands } from './queries';
import type { ActionView } from './types';

const props = withDefaults(defineProps<{ action?: ActionView | null; mode?: 'reschedule' | 'drop' }>(), { action: null, mode: 'reschedule' });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();
const formId = 'action-plans-action-change-form';
const dueOn = ref('');
const reason = ref('');
const formError = ref<string | null>(null);
const commands = useActionCommands(() => props.action?.id ?? '');
const pending = computed(() => commands.reschedule.pending || commands.drop.pending);
const dirty = computed(() => reason.value !== '' || (props.mode === 'reschedule' && dueOn.value !== (props.action?.dueOn ?? '')));

watch(open, (opened) => {
  if (!opened) return;
  dueOn.value = props.action?.dueOn ?? '';
  reason.value = '';
  formError.value = null;
});

async function onSubmit() {
  const action = props.action;
  if (!action) return;
  const options = { expectedVersion: action.version };
  const saved = props.mode === 'reschedule'
    ? await commands.reschedule.run({ dueOn: dueOn.value, reason: reason.value.trim() || null }, options)
    : await commands.drop.run({ reason: reason.value.trim() }, options);
  if (!saved) {
    formError.value = (props.mode === 'reschedule' ? commands.reschedule.message : commands.drop.message) ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`huvela.action_plans.${mode}.title`, { title: action?.title ?? '' })"
    :form-id="formId"
    :submit-label="t(`huvela.action_plans.${mode}.submit`)"
    :loading="pending"
    :dirty="dirty"
  >
    <template #intro>
      {{ mode === 'reschedule' ? t('huvela.action_plans.reschedule.intro', { date: action ? format.date(action.dueOn) : '' }) : t('huvela.action_plans.drop.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        v-if="mode === 'reschedule'"
        name="dueOn"
        :label="t('huvela.action_plans.fields.due_on')"
        required
      >
        <UInput
          v-model="dueOn"
          class="w-full"
          type="date"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.action_plans.fields.reason')"
        :hint="mode === 'reschedule' ? t('huvela.action_plans.fields.optional') : undefined"
        :required="mode === 'drop'"
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :rows="3"
          :maxlength="2000"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
