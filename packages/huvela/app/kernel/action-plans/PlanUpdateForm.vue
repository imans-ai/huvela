<script setup lang="ts">
/**
 * Records a Plan Update: how the plan is going (`on_track`, `at_risk`, `off_track`) and a note. A
 * Plan Update is kept as written; the form says so, and asks not to describe individuals.
 */
import { computed, ref, watch } from 'vue';
import { usePlanCommands } from './queries';
import { type PlanView, UPDATE_STATUSES, type UpdateStatus } from './types';

const props = withDefaults(defineProps<{ plan?: PlanView | null }>(), { plan: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'action-plans-update-form';
const status = ref<UpdateStatus>('on_track');
const note = ref('');
const formError = ref<string | null>(null);
const { recordUpdate } = usePlanCommands(() => props.plan?.id ?? '');

const statusItems = computed(() => UPDATE_STATUSES.map(value => ({
  value,
  label: t(`huvela.action_plans.statuses.${value}`),
  description: t(`huvela.action_plans.statuses.${value}_description`),
})));

watch(open, (opened) => {
  if (!opened) return;
  status.value = props.plan?.latestStatus ?? 'on_track';
  note.value = '';
  formError.value = null;
});

async function onSubmit() {
  if (!props.plan) return;
  const saved = await recordUpdate.run({ status: status.value, note: note.value.trim() }, { expectedVersion: props.plan.version });
  if (!saved) {
    formError.value = recordUpdate.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.action_plans.update.title')"
    :form-id="formId"
    :submit-label="t('huvela.action_plans.update.submit')"
    :loading="recordUpdate.pending"
    :dirty="note !== ''"
  >
    <template #intro>
      {{ t('huvela.action_plans.update.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="status"
        :label="t('huvela.action_plans.fields.status')"
        required
      >
        <URadioGroup
          v-model="status"
          :items="statusItems"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.action_plans.fields.note')"
        :description="t('huvela.action_plans.fields.no_individuals')"
        required
      >
        <UTextarea
          v-model="note"
          class="w-full"
          :rows="4"
          :maxlength="2000"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
