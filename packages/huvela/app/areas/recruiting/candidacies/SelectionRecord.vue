<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ id: string; version: number; editable: boolean; rejected: boolean }>();
const emit = defineEmits<{ saved: [] }>();
const { t, d } = useI18n();
const k = (key: string) => `huvela.recruiting.selection_support.${key}`;
type Entry = {
  id: string; at: string; kind: string;
  details?: { description?: string; grounds?: string; rationale?: string; outcome?: string } | null;
  protectedDetails?: { targetGroup?: string; declared?: boolean; options?: string[] } | null;
};
const path = () => `/api/huvela/ui/recruiting/candidacies/${props.id}/selection-record`;
const query = useHuvelaQuery<Entry[]>(path);
const save = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', path);
const open = ref(false);
const kind = ref('correction');
const description = ref('');
const means = ref('');
const targetGroup = ref('');
const declared = ref(false);
const options = ref<string[]>([]);
const requestedAt = ref('');
const rationale = ref('');
const outcome = ref('upheld');
const types = computed(() => ['correction', 'declaration', 'accommodation', ...(props.rejected ? ['reconsideration'] : [])].map(value => ({ value, label: t(k(value)) })));
const accommodationOptions = computed(() => ['interpreter', 'accessible_venue', 'extra_time', 'accessible_material'].map(value => ({ value, label: t(k(value)) })));
const outcomes = computed(() => ['upheld', 'reopened'].map(value => ({ value, label: t(k(value)) })));

async function submit() {
  let values: Record<string, unknown>;
  switch (kind.value) {
    case 'declaration':
      values = { targetGroup: targetGroup.value, declared: declared.value, means: means.value };
      break;
    case 'accommodation':
      values = { options: options.value };
      break;
    case 'reconsideration': {
      const date = new Date(requestedAt.value);
      if (!Number.isFinite(date.valueOf())) return;
      values = { requestedAt: date.toISOString(), means: means.value, grounds: description.value, rationale: rationale.value, outcome: outcome.value };
      break;
    }
    default: values = { description: description.value, means: means.value };
  }
  if (!await save.run({ ...values, kind: kind.value }, { expectedVersion: props.version })) return;
  open.value = false;
  description.value = '';
  means.value = '';
  targetGroup.value = '';
  declared.value = false;
  options.value = [];
  requestedAt.value = '';
  rationale.value = '';
  outcome.value = 'upheld';
  await query.refresh();
  emit('saved');
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader :title="t(k('selection_record'))">
      <template #actions>
        <UButton
          v-if="editable"
          :label="t(k('add_record'))"
          @click="kind = 'correction'; open = true"
        />
      </template>
    </ImansSectionHeader>
    <HuvelaRegion :query="query">
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="record in data"
            :key="record.id"
            class="flex flex-col gap-1 py-3"
          >
            <span class="font-medium">{{ t(k(record.kind)) }} · {{ d(new Date(record.at), 'short') }}</span>
            <span v-if="record.details?.description">{{ record.details.description }}</span>
            <span v-if="record.details?.outcome">{{ t(k(record.details.outcome)) }} · {{ record.details.rationale }}</span>
            <span v-if="record.protectedDetails?.targetGroup">{{ record.protectedDetails.targetGroup }} · {{ t(k(record.protectedDetails.declared ? 'declared' : 'not_declared')) }}</span>
            <span v-if="record.protectedDetails?.options">{{ record.protectedDetails.options.map((option) => t(k(option))).join(', ') }}</span>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      :title="t(k('add_record'))"
      form-id="recruiting-selection-record"
      :submit-label="t(k('add_record'))"
      :loading="save.pending"
      :dirty="true"
    >
      <form
        id="recruiting-selection-record"
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <UFormField :label="t(k('record_kind'))">
          <USelect
            v-model="kind"
            :items="types"
          />
        </UFormField>
        <UFormField
          v-if="kind === 'declaration'"
          :label="t(k('target_group'))"
          required
        >
          <UInput v-model="targetGroup" />
        </UFormField>
        <UCheckbox
          v-if="kind === 'declaration'"
          v-model="declared"
          :label="t(k('declared'))"
        />
        <UFormField
          v-if="kind === 'accommodation'"
          :label="t(k('accommodation'))"
        >
          <USelectMenu
            v-model="options"
            :items="accommodationOptions"
            value-key="value"
            multiple
          />
        </UFormField>
        <UFormField
          v-if="kind !== 'accommodation'"
          :label="t(k('means'))"
          required
        >
          <UInput v-model="means" />
        </UFormField>
        <UFormField
          v-if="kind === 'correction' || kind === 'reconsideration'"
          :label="t(k(kind === 'correction' ? 'description' : 'grounds'))"
          required
        >
          <UTextarea v-model="description" />
        </UFormField>
        <template v-if="kind === 'reconsideration'">
          <UFormField
            :label="t(k('requested_at'))"
            required
          >
            <UInput
              v-model="requestedAt"
              type="datetime-local"
            />
          </UFormField>
          <UFormField :label="t(k('outcome'))">
            <USelect
              v-model="outcome"
              :items="outcomes"
            />
          </UFormField>
          <UFormField
            :label="t(k('rationale'))"
            required
          >
            <UTextarea v-model="rationale" />
          </UFormField>
        </template>
        <ImansFormError :message="save.message" />
      </form>
    </ImansFormSlideover>
  </section>
</template>
