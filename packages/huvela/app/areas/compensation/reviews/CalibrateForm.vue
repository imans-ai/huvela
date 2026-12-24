<script setup lang="ts">
/**
 * Compensation's revision of one row in calibration, in a slideover: a percent per component of the
 * review, a justification, and the specialist's "review requested" mark (no reason is shown to
 * anyone). The server resolves the new pay, guides and flags it.
 */
import { computed, reactive, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { type Component, type ReviewRowView, componentsOf, isPercent, previewNewPay } from './model';

const props = defineProps<{ row: ReviewRowView; components: readonly Component[] }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const draft = reactive<{ components: Partial<Record<Component, string>>; justification: string; reviewRequested: boolean; error: string | null }>({
  components: {},
  justification: '',
  reviewRequested: false,
  error: null,
});

watch(open, (opened) => {
  if (!opened) return;
  const components: Partial<Record<Component, string>> = {};
  for (const key of props.components) components[key] = props.row.components?.[key] ?? '';
  draft.components = components;
  draft.justification = props.row.justification ?? '';
  draft.reviewRequested = props.row.reviewRequested ?? false;
  draft.error = null;
});

const preview = computed(() => (props.row.baseline?.amount ? previewNewPay(props.row.baseline.amount, componentsOf(draft.components)) : null));
const command = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => `/api/huvela/ui/compensation/review-rows/${props.row.id}/calibrate`);
const formId = `calibrate-${props.row.id}`;

async function onSubmit() {
  if (!props.components.every(key => isPercent(draft.components[key] ?? ''))) {
    draft.error = t('huvela.compensation.reviews.worksheet.percent_format');
    return;
  }
  const saved = await command.run({ components: componentsOf(draft.components), justification: draft.justification.trim() || null, reviewRequested: draft.reviewRequested }, { expectedVersion: props.row.version });
  if (!saved) {
    draft.error = command.message ?? '';
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.compensation.reviews.calibration.title', { name: row.name })"
    :form-id="formId"
    :submit-label="t('huvela.compensation.reviews.calibration.save')"
    :loading="command.pending"
  >
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        v-for="key in components"
        :key="key"
        :label="t(`huvela.compensation.reviews.components.${key}`)"
      >
        <UInput
          v-model="draft.components[key]"
          inputmode="decimal"
          class="w-full"
        />
      </UFormField>
      <p
        v-if="preview"
        class="text-sm tabular-nums text-muted"
      >
        {{ t('huvela.compensation.reviews.calibration.preview', { amount: preview }) }}
      </p>
      <UFormField
        :label="t('huvela.compensation.reviews.worksheet.justification')"
        :description="t('huvela.compensation.reviews.actions.no_sensitive')"
      >
        <UTextarea
          v-model="draft.justification"
          class="w-full"
          :rows="3"
          maxlength="2000"
        />
      </UFormField>
      <USwitch
        v-model="draft.reviewRequested"
        :label="t('huvela.compensation.reviews.calibration.review_requested')"
      />
      <ImansFormError :message="draft.error" />
    </form>
  </ImansFormSlideover>
</template>
