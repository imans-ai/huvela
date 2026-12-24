<script setup lang="ts">
/**
 * The ending actions on a relationship, in a slideover, with the version the section read:
 *
 * - `terminate`: the last day worked (inclusive) and a reason from the Catalog; it goes to its
 *   approver and, once approved, the relationship ends after that day. A future day changes nothing
 *   until then. When `journeys` takes over the termination step, the same two fields open an
 *   Offboarding Case there instead, and the form goes to it.
 * - `reinstate`: removes the end of an ended relationship (same relationship, same number), after
 *   approval.
 * - `cancel`: cancels an approved termination whose last day has not passed, with a reason.
 * - `withdraw`, `withdraw_transfer`: withdraws a termination, reinstatement or transfer still
 *   waiting for its decision.
 * - `resubmit`: sends a returned termination or reinstatement back to its approver.
 *
 * Terminate and reinstate send the relationship's version; the other actions are the Movement
 * engine's and send the Movement's.
 *
 * Wording follows the kind (an internship ends, an office ends).
 */
import { computed, ref, watch } from 'vue';
import { useHandoverOptions } from '../core/queries';
import { kindWord } from '../core/types';
import {
  useCancelTermination, useEndingOptions, useHandOverTermination, useRequestReinstatement, useRequestTermination, useResubmitEnding, useWithdrawEnding,
} from './queries';
import { type ChainChapter, type EndingAction, reasonLabel } from './types';

const props = defineProps<{ chapter: ChainChapter | null; action: EndingAction; movementId: string; movementVersion: number; today: string }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const KEY = 'huvela.people.relationships_chains';
const formId = 'relationships-chains-ending';

const lastDay = ref('');
const reasonCode = ref('');
const reason = ref('');
const formError = ref<string | null>(null);

const relationshipId = () => props.chapter?.relationshipId ?? '';
const movementId = () => props.movementId;
const legalEntityId = () => props.chapter?.legalEntity.id ?? '';

const options = useEndingOptions(legalEntityId);
const reasonItems = computed(() => (options.data?.reasons ?? []).map(item => ({ value: item.code, label: reasonLabel(item, locale.value, t) })));

watch(open, (opened) => {
  if (!opened) return;
  lastDay.value = props.today;
  reasonCode.value = '';
  reason.value = '';
  formError.value = null;
});

const handover = useHandoverOptions();
const offboarding = computed(() => props.action === 'terminate' && handover.data?.offboarding === true);
const terminate = useRequestTermination(relationshipId);
const handOver = useHandOverTermination(relationshipId);
const reinstate = useRequestReinstatement(relationshipId);
const cancel = useCancelTermination(movementId);
const withdraw = useWithdrawEnding(movementId);
const resubmit = useResubmitEnding(movementId);
const command = computed(() => (offboarding.value ? handOver : ({ terminate, reinstate, cancel, withdraw, resubmit, withdraw_transfer: withdraw })[props.action]));

const kind = computed(() => props.chapter?.kind ?? 'employee');
const relationshipWord = computed(() => t(kindWord(kind.value, 'relationship')));
const title = computed(() => t(`${KEY}.forms.${props.action}.title`, { relationship: relationshipWord.value }));
const intro = computed(() => t(offboarding.value ? `${KEY}.forms.terminate.handover_intro` : `${KEY}.forms.${props.action}.intro`, { relationship: relationshipWord.value }));
const submitLabel = computed(() => t(offboarding.value ? `${KEY}.forms.terminate.handover_submit` : `${KEY}.forms.${props.action}.submit`));

async function onSubmit() {
  const version = props.chapter?.version;
  if (version === undefined) return;
  const onRelationship = { expectedVersion: version };
  const onMovement = { expectedVersion: props.movementVersion };
  let saved: unknown;
  if (props.action === 'terminate') {
    if (!reasonCode.value) {
      formError.value = t(`${KEY}.errors.reason_required`);
      return;
    }
    if (offboarding.value) {
      const opened = await handOver.run({ lastDay: lastDay.value, reasonCode: reasonCode.value }, onRelationship);
      if (!opened) {
        formError.value = handOver.message ?? null;
        return;
      }
      open.value = false;
      await navigateTo(opened.to);
      return;
    }
    saved = await terminate.run({ lastDay: lastDay.value, reasonCode: reasonCode.value }, onRelationship);
  }
  else if (props.action === 'reinstate') saved = await reinstate.run({ reasonCode: null }, onRelationship);
  else if (props.action === 'cancel') {
    if (!reason.value.trim()) {
      formError.value = t(`${KEY}.errors.reason_required`);
      return;
    }
    saved = await cancel.run({ reason: reason.value.trim() }, onMovement);
  }
  else if (props.action === 'withdraw' || props.action === 'withdraw_transfer') saved = await withdraw.run({ reason: reason.value.trim() || null }, onMovement);
  else saved = await resubmit.run({}, onMovement);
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
    :title="title"
    :form-id="formId"
    :submit-label="submitLabel"
    :loading="command.pending"
    :dirty="true"
  >
    <template #intro>
      {{ intro }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <template v-if="action === 'terminate'">
        <UFormField
          name="lastDay"
          :label="t(`${KEY}.fields.last_day`)"
          :description="t(`${KEY}.fields.last_day_help`)"
          required
        >
          <UInput
            v-model="lastDay"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="reasonCode"
          :label="t(`${KEY}.fields.reason`)"
          required
        >
          <USelect
            v-model="reasonCode"
            class="w-full"
            :items="reasonItems"
            :placeholder="t(`${KEY}.fields.reason_placeholder`)"
          />
        </UFormField>
      </template>
      <UFormField
        v-if="action === 'cancel' || action === 'withdraw' || action === 'withdraw_transfer'"
        name="reason"
        :label="t(`${KEY}.fields.why`)"
        :hint="action === 'cancel' ? undefined : t(`${KEY}.form.optional`)"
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
