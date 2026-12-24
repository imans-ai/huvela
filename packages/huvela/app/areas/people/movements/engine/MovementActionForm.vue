<script setup lang="ts">
/**
 * Withdrawing or cancelling a Movement, in a slideover, with the version the page read:
 *
 * - `withdraw`: a draft, a stale or a pending Movement (its Approval Case is cancelled); nothing is
 *   written to the facts.
 * - `cancel`: an applied Movement whose effective date is still ahead; its future rows go with it.
 */
import { computed, ref, watch } from 'vue';
import { useCancelMovement, useWithdrawMovement } from './queries';
import type { MovementSummary } from './types';

const props = defineProps<{ movement: MovementSummary | null; action: 'withdraw' | 'cancel' }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const reason = ref('');
const formError = ref<string | null>(null);
const formId = 'movements-engine-action';

watch(open, (opened) => {
  if (!opened) return;
  reason.value = '';
  formError.value = null;
});

const id = () => props.movement?.id ?? '';
const withdraw = useWithdrawMovement(id);
const cancel = useCancelMovement(id);
const command = computed(() => (props.action === 'withdraw' ? withdraw : cancel));

async function onSubmit() {
  const version = props.movement?.version;
  if (version === undefined) return;
  const done = props.action === 'withdraw'
    ? await withdraw.run({ reason: reason.value.trim() || null }, { expectedVersion: version })
    : await cancel.run({ reason: reason.value.trim() }, { expectedVersion: version });
  if (!done) {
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
    :title="t(`huvela.people.movements_engine.actions.${action}_title`)"
    :form-id="formId"
    :submit-label="t(`huvela.people.movements_engine.actions.${action}_submit`)"
    :loading="command.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t(`huvela.people.movements_engine.actions.${action}_intro`) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="reason"
        :label="t('huvela.people.movements_engine.fields.action_reason')"
        :required="action === 'cancel'"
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
