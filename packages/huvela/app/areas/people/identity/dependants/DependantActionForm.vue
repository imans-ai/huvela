<script setup lang="ts">
/**
 * One action on a Dependant or a Designation, in a slideover, with the version the panel read:
 *
 * - `end`: HR ends a Designation on a day (its last day in force).
 * - `cancel`: HR cancels a Designation recorded by mistake, with a reason.
 * - `dispose`: HR disposes of a Dependant proposed for disposal, with a reason.
 * - `withdraw_dependant`, `withdraw_designation`: the person withdraws a proposal still waiting.
 */
import { computed, ref, watch } from 'vue';
import { useCancelDesignation, useDisposeDependant, useEndDesignation, useWithdrawDependant, useWithdrawDesignation } from './queries';
import type { Dependant, DependantAction, Designation } from './types';

const props = withDefaults(defineProps<{
  action: DependantAction;
  dependant?: Dependant | null;
  designation?: Designation | null;
  today: string;
}>(), {
  dependant: null,
  designation: null,
});
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'identity-dependants-action';
const reason = ref('');
const on = ref(props.today);
const formError = ref<string | null>(null);

watch(open, (opened) => {
  if (!opened) return;
  reason.value = '';
  on.value = props.today;
  formError.value = null;
});

const designationId = () => props.designation?.id ?? '';
const dependantId = () => props.dependant?.id ?? '';
const end = useEndDesignation(designationId);
const cancel = useCancelDesignation(designationId);
const dispose = useDisposeDependant(dependantId);
const withdrawDependant = useWithdrawDependant(dependantId);
const withdrawDesignation = useWithdrawDesignation(designationId);
const command = computed(() => ({ end, cancel, dispose, withdraw_dependant: withdrawDependant, withdraw_designation: withdrawDesignation })[props.action]);
const needsReason = computed(() => props.action === 'cancel' || props.action === 'dispose');

async function onSubmit() {
  let saved: unknown;
  if (props.action === 'end' && props.designation) saved = await end.run({ on: on.value, reason: reason.value.trim() || null }, { expectedVersion: props.designation.version });
  else if (props.action === 'cancel' && props.designation) saved = await cancel.run({ reason: reason.value.trim() }, { expectedVersion: props.designation.version });
  else if (props.action === 'dispose' && props.dependant) saved = await dispose.run({ reason: reason.value.trim() }, { expectedVersion: props.dependant.version });
  else if (props.action === 'withdraw_dependant' && props.dependant) saved = await withdrawDependant.run({}, { expectedVersion: props.dependant.version });
  else if (props.action === 'withdraw_designation' && props.designation) saved = await withdrawDesignation.run({}, { expectedVersion: props.designation.version });
  if (!saved) {
    formError.value = command.value.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`huvela.people.identity_dependants.actions.${action}_title`)"
    :form-id="formId"
    :submit-label="t(`huvela.people.identity_dependants.actions.${action}_submit`)"
    :loading="command.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t(`huvela.people.identity_dependants.actions.${action}_intro`) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        v-if="action === 'end'"
        name="on"
        :label="t('huvela.people.identity_dependants.fields.last_day')"
        required
      >
        <UInput
          v-model="on"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="needsReason || action === 'end'"
        name="reason"
        :label="t('huvela.people.identity_dependants.fields.reason')"
        :required="needsReason"
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
