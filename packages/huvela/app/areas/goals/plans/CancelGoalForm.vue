<script setup lang="ts">
/**
 * Cancels a goal with a reason, in a slideover. The reason is kept with the goal; the form sends
 * the version the goal was read at.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import type { GoalDetail } from './model';
import { useGoalActions } from './queries';

const props = defineProps<{ goal: GoalDetail }>();
const emit = defineEmits<{ saved: [goal: GoalDetail] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const schema = z.object({ reason: z.string().trim().min(1).max(1000) });
const form = useImansForm(schema, { reason: '' });
watch(open, (opened) => {
  if (opened) form.reset({ reason: '' });
});

const actions = useGoalActions(() => props.goal.id);
const pending = computed(() => actions.cancel.pending);

async function onSubmit(): Promise<void> {
  const saved = await actions.cancel.run({ reason: form.state.reason.trim() }, { expectedVersion: props.goal.version });
  if (!saved) {
    form.clearErrors();
    form.formError.value = actions.cancel.message ?? '';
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
    :title="t('huvela.goals.plans.cancel.title')"
    :form-id="form.id"
    :submit-label="t('huvela.goals.plans.cancel.submit')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.goals.plans.cancel.intro', { title: goal.title }) }}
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
        name="reason"
        :label="t('huvela.goals.plans.cancel.reason')"
        :description="t('huvela.goals.plans.fields.description_help')"
        required
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="3"
          maxlength="1000"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
