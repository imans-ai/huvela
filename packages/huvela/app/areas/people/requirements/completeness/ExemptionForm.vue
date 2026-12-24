<script setup lang="ts">
/**
 * Records or lifts a Requirement Exemption, in a slideover:
 *
 * - `exempt`: one of the findings that may be exempted, the reason and the follow-up date (after
 *   today). The exemption counts for this purpose only; on the follow-up date HR gets a Task to
 *   review it. Nothing is lifted by itself.
 * - `lift`: the reason; the finding counts again. Sends the exemption's version.
 */
import { computed, ref, watch } from 'vue';
import { useExemptRequirement, useLiftExemption } from './queries';
import type { Exemption, Finding } from './types';

const props = defineProps<{
  relationshipId: string;
  purpose: string;
  mode: 'exempt' | 'lift';
  findings: readonly Finding[];
  exemption: Exemption | null;
  today: string;
}>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.people.requirements_completeness.exemptions';
const formId = 'requirements-completeness-exemption';

const requirementKey = ref('');
const reason = ref('');
const followUpBy = ref('');
const formError = ref<string | null>(null);

const label = (key: string | null, fallback: string) => {
  if (!key) return fallback;
  const text = t(key);
  return text === key ? fallback : text;
};
const requirementItems = computed(() => props.findings.map(finding => ({
  value: finding.requirement.key,
  label: label(finding.requirement.labelKey, finding.requirement.documentType ?? finding.requirement.field ?? finding.requirement.key),
})));

watch(open, (opened) => {
  if (!opened) return;
  requirementKey.value = props.findings[0]?.requirement.key ?? '';
  reason.value = '';
  followUpBy.value = '';
  formError.value = null;
});

const exempt = useExemptRequirement(() => props.relationshipId);
const lift = useLiftExemption(() => props.exemption?.id ?? '');
const command = computed(() => (props.mode === 'exempt' ? exempt : lift));

async function onSubmit() {
  if (!reason.value.trim()) {
    formError.value = t(`${KEY}.reason_required`);
    return;
  }
  let saved: unknown;
  if (props.mode === 'exempt') {
    if (!requirementKey.value || !followUpBy.value) {
      formError.value = t(`${KEY}.fields_required`);
      return;
    }
    saved = await exempt.run({ requirementKey: requirementKey.value, purpose: props.purpose, reason: reason.value.trim(), followUpBy: followUpBy.value });
  }
  else {
    if (!props.exemption) return;
    saved = await lift.run({ reason: reason.value.trim() }, { expectedVersion: props.exemption.version });
  }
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
    :title="t(`${KEY}.${mode}_title`)"
    :form-id="formId"
    :submit-label="t(`${KEY}.${mode}_submit`)"
    :loading="command.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t(`${KEY}.${mode}_intro`) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <template v-if="mode === 'exempt'">
        <UFormField
          name="requirementKey"
          :label="t(`${KEY}.requirement`)"
          required
        >
          <USelect
            v-model="requirementKey"
            class="w-full"
            :items="requirementItems"
          />
        </UFormField>
        <UFormField
          name="followUpBy"
          :label="t(`${KEY}.follow_up_by`)"
          :description="t(`${KEY}.follow_up_by_help`)"
          required
        >
          <UInput
            v-model="followUpBy"
            type="date"
            class="w-full"
            :min="today"
          />
        </UFormField>
      </template>
      <UFormField
        name="reason"
        :label="t(`${KEY}.reason`)"
        required
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
