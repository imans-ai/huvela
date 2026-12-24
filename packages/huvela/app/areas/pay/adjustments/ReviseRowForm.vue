<script setup lang="ts">
/**
 * One row of a Collective Adjustment, in a slideover: its explanation and before-and-after, and,
 * while nobody is deciding the adjustment, the analyst's revision: settle it with the amount on the
 * data-base (never below the base pay in force) or exclude it, always with a note. A revision
 * returns a previewed adjustment to draft; the later intervals carry the same increase.
 */
import { computed, watch } from 'vue';
import { showRowFailure } from './failure';
import { useReviseRow } from './queries';
import RowExplanation from './RowExplanation.vue';
import { type AdjustmentRow, reviseSchema } from './types';

const props = defineProps<{ adjustmentId: string; version: number; row: AdjustmentRow | null; canRevise: boolean }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const command = useReviseRow(() => props.adjustmentId);
const initial = () => ({
  state: props.row?.state === 'excluded' ? 'excluded' as const : 'resolved' as const,
  proposedAmount: props.row?.proposedAmount ?? props.row?.plannedAmount ?? '',
  note: props.row?.note ?? '',
});
const form = useImansForm(reviseSchema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const stateItems = computed(() => (['resolved', 'excluded'] as const).map(value => ({ value, label: t(`huvela.pay.adjustments.revise.states.${value}`) })));
const title = computed(() => props.row?.displayName ?? t('huvela.pay.adjustments.row.title'));

async function onSubmit() {
  if (!props.row || !props.canRevise) return;
  const saved = await command.run({
    relationshipId: props.row.relationshipId,
    state: form.state.state,
    proposedAmount: form.state.state === 'resolved' ? form.state.proposedAmount.trim() || null : null,
    note: form.state.note.trim(),
  }, { expectedVersion: props.version });
  if (!saved) {
    showRowFailure(form, command, Object.keys(form.state));
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-if="canRevise"
    v-model:open="open"
    :title="title"
    :form-id="form.id"
    :submit-label="t('huvela.pay.adjustments.revise.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.pay.adjustments.revise.intro') }}
    </template>
    <div class="flex flex-col gap-6">
      <RowExplanation
        v-if="row"
        :row="row"
      />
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
          :label="t('huvela.pay.adjustments.revise.state')"
          required
        >
          <URadioGroup
            v-model="form.state.state"
            :items="stateItems"
          />
        </UFormField>
        <UFormField
          v-if="form.state.state === 'resolved'"
          name="proposedAmount"
          :label="t('huvela.pay.adjustments.revise.amount')"
          :description="t('huvela.pay.adjustments.revise.amount_help')"
          required
        >
          <UInput
            v-model="form.state.proposedAmount"
            class="w-full"
            inputmode="decimal"
            maxlength="20"
          />
        </UFormField>
        <UFormField
          name="note"
          :label="t('huvela.pay.adjustments.revise.note')"
          :description="t('huvela.pay.adjustments.revise.note_help')"
          required
        >
          <UTextarea
            v-model="form.state.note"
            class="w-full"
            :rows="3"
            maxlength="500"
          />
        </UFormField>
        <ImansFormError :message="form.formError.value" />
      </UForm>
    </div>
  </ImansFormSlideover>
  <USlideover
    v-else
    v-model:open="open"
    :title="title"
  >
    <template #body>
      <RowExplanation
        v-if="row"
        :row="row"
      />
    </template>
  </USlideover>
</template>
