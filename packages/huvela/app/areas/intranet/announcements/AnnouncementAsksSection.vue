<script setup lang="ts">
/**
 * What an announcement asks of its readers, in the announcement editor: a Read Confirmation with
 * its deadline in the reader's business days and until when people who join the Audience later are
 * asked; the common-area flag (a printable notice); and a linked Policy Document for what must bind
 * the person. Confirmation is chosen before the first publication and cannot be switched on or off
 * afterwards; it always passes review and needs three people at least. A Read Confirmation is not
 * an Acceptance: what binds goes in a Policy Document.
 */
import { computed } from 'vue';
import { usePolicies } from '../../../kernel/documents';
import type { AnnouncementAsks } from './types';

const props = defineProps<{ published: boolean }>();
const asks = defineModel<AnnouncementAsks>({ required: true });

const { t } = useI18n();
const NO_POLICY = 'none';
const policies = usePolicies();
const policyItems = computed(() => [
  { value: NO_POLICY, label: t('huvela.intranet.announcements.editor.no_policy') },
  ...(policies.data ?? []).map(item => ({ value: item.id, label: item.title })),
]);
const policy = computed<string>({
  get: () => asks.value.policyId ?? NO_POLICY,
  set: (value) => {
    asks.value = { ...asks.value, policyId: value === NO_POLICY ? null : value };
  },
});
const required = computed<boolean>({
  get: () => asks.value.confirmationRequired,
  set: (value) => {
    asks.value = { ...asks.value, confirmationRequired: value, dueDays: value ? asks.value.dueDays ?? 5 : null };
  },
});
const dueDays = computed<number | null>({
  get: () => asks.value.dueDays ?? 5,
  set: (value) => {
    asks.value = { ...asks.value, dueDays: value ?? 5 };
  },
});
const enrolmentItems = computed(() => (['due_date', 'expiry'] as const).map(value => ({
  value,
  label: t(`huvela.intranet.announcements.editor.enrolment.${value}`),
})));
const enrolment = computed<'due_date' | 'expiry'>({
  get: () => asks.value.enrolment,
  set: (value) => {
    asks.value = { ...asks.value, enrolment: value };
  },
});
const commonArea = computed<boolean>({
  get: () => asks.value.commonArea,
  set: (value) => {
    asks.value = { ...asks.value, commonArea: value };
  },
});
</script>

<template>
  <ImansFormSection
    :title="t('huvela.intranet.announcements.editor.title')"
    :description="t('huvela.intranet.announcements.editor.help')"
  >
    <USwitch
      v-model="required"
      :label="t('huvela.intranet.announcements.editor.required')"
      :description="props.published ? t('huvela.intranet.announcements.editor.required_fixed') : t('huvela.intranet.announcements.editor.required_help')"
      :disabled="props.published"
    />
    <template v-if="required">
      <UFormField
        name="readConfirmation.dueDays"
        :label="t('huvela.intranet.announcements.editor.due_days')"
        :description="t('huvela.intranet.announcements.editor.due_days_help')"
      >
        <UInputNumber
          v-model="dueDays"
          :min="1"
          :max="60"
          :disabled="props.published"
        />
      </UFormField>
      <UFormField
        name="readConfirmation.enrolment"
        :label="t('huvela.intranet.announcements.editor.enrolment_label')"
      >
        <URadioGroup
          v-model="enrolment"
          :items="enrolmentItems"
          :disabled="props.published"
        />
      </UFormField>
      <p class="text-sm text-muted">
        {{ t('huvela.intranet.announcements.editor.follow_up_note') }}
      </p>
    </template>
    <UFormField
      v-if="policies.status === 'ready' || policies.status === 'empty'"
      name="policyId"
      :label="t('huvela.intranet.announcements.editor.policy')"
      :description="t('huvela.intranet.announcements.editor.policy_help')"
    >
      <USelect
        v-model="policy"
        class="w-full"
        :items="policyItems"
      />
    </UFormField>
    <USwitch
      v-model="commonArea"
      :label="t('huvela.intranet.announcements.editor.common_area')"
      :description="t('huvela.intranet.announcements.editor.common_area_help')"
    />
  </ImansFormSection>
</template>
