<script setup lang="ts">
/**
 * Sets or lifts a Visibility Restriction, in a slideover:
 *
 * - `set`: a reason (required; kept with the decision and seen only by those who may restrict), the
 *   first day (today or later) and an optional last day.
 * - `lift`: the first day it no longer applies (today or later) and an optional reason, with the
 *   version the tab read.
 */
import { computed, ref, watch } from 'vue';
import { useLiftVisibilityRestriction, useSetVisibilityRestriction } from './queries';
import type { RestrictionView } from './types';

const props = defineProps<{
  personId: string;
  mode: 'set' | 'lift';
  restriction: RestrictionView | null;
  /** Today, as the server read it. */
  today: string;
}>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const reason = ref('');
const validFrom = ref('');
const validTo = ref('');
const on = ref('');
const formError = ref<string | null>(null);
const fieldErrors = ref<Record<string, string>>({});
const formId = 'directory-restriction';
const idempotencyKey = ref('');

watch(open, (opened) => {
  if (!opened) return;
  reason.value = '';
  validFrom.value = props.today;
  validTo.value = '';
  on.value = props.today;
  formError.value = null;
  fieldErrors.value = {};
  idempotencyKey.value = crypto.randomUUID();
});

const setCommand = useSetVisibilityRestriction();
const liftCommand = useLiftVisibilityRestriction(() => props.restriction?.id ?? '');
const command = computed(() => (props.mode === 'set' ? setCommand : liftCommand));

function check(): boolean {
  const errors: Record<string, string> = {};
  if (props.mode === 'set') {
    if (!reason.value.trim()) errors.reason = t('huvela.people.directory.errors.reason_required');
    if (validFrom.value && validFrom.value < props.today) errors.validFrom = t('huvela.people.directory.errors.starts_in_past');
    if (validTo.value && validFrom.value && validTo.value < validFrom.value) errors.validTo = t('huvela.people.directory.errors.period_invalid');
  }
  else if (on.value && on.value < props.today) {
    errors.on = t('huvela.people.directory.errors.lift_in_past');
  }
  fieldErrors.value = errors;
  return Object.keys(errors).length === 0;
}

async function onSubmit() {
  if (!check()) return;
  let saved: unknown;
  if (props.mode === 'set') {
    saved = await setCommand.run({
      personId: props.personId,
      reason: reason.value.trim(),
      validFrom: validFrom.value || null,
      validTo: validTo.value || null,
    }, { idempotencyKey: idempotencyKey.value });
  }
  else {
    const version = props.restriction?.version;
    if (version === undefined) return;
    saved = await liftCommand.run({ on: on.value || null, reason: reason.value.trim() || null }, { expectedVersion: version });
  }
  if (!saved) {
    const failed = command.value;
    formError.value = failed.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`huvela.people.directory.restriction.${mode}_title`)"
    :form-id="formId"
    :submit-label="t(`huvela.people.directory.restriction.${mode}_submit`)"
    :loading="command.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t(`huvela.people.directory.restriction.${mode}_intro`) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      novalidate
      @submit.prevent="onSubmit"
    >
      <template v-if="mode === 'set'">
        <UFormField
          name="validFrom"
          :label="t('huvela.people.directory.restriction.valid_from')"
          :error="fieldErrors.validFrom"
          required
        >
          <UInput
            v-model="validFrom"
            type="date"
            :min="today"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="validTo"
          :label="t('huvela.people.directory.restriction.valid_to')"
          :hint="t('huvela.people.directory.restriction.optional')"
          :description="t('huvela.people.directory.restriction.valid_to_help')"
          :error="fieldErrors.validTo"
        >
          <UInput
            v-model="validTo"
            type="date"
            :min="validFrom || today"
            class="w-full"
          />
        </UFormField>
      </template>
      <UFormField
        v-else
        name="on"
        :label="t('huvela.people.directory.restriction.lift_on')"
        :error="fieldErrors.on"
        required
      >
        <UInput
          v-model="on"
          type="date"
          :min="today"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.people.directory.restriction.reason')"
        :description="t(`huvela.people.directory.restriction.${mode}_reason_help`)"
        :hint="mode === 'lift' ? t('huvela.people.directory.restriction.optional') : undefined"
        :error="fieldErrors.reason"
        :required="mode === 'set'"
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :rows="3"
          :maxlength="1000"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
