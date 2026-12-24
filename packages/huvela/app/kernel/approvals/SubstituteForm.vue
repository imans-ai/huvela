<script setup lang="ts">
/**
 * Names a Substitute, in a slideover: who stands in, from when to when, for which Request Types
 * (all when none is chosen) and why. The approver is the viewer; a manager of approvals may name
 * one for someone else. A Substitute only decides approvals; they see nothing else.
 */
import { computed, ref, watch } from 'vue';
import { useHuvelaCommand } from '../screens';
import { type RequestTypeRoutes, type SubstituteRow, type SubstituteState, substituteInput, substituteSchema } from './forms';
import { useApproverSearch } from './queries';

const props = defineProps<{ requestTypes: readonly RequestTypeRoutes[]; forOthers: boolean }>();
const emit = defineEmits<{ saved: [substitute: SubstituteRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const empty = (): SubstituteState => ({ approverPersonId: '', substitutePersonId: '', from: '', to: '', requestTypes: [], reason: '' });
const form = useImansForm(substituteSchema, empty());
let idempotencyKey = `approvals:${globalThis.crypto.randomUUID()}`;
const substituteText = ref('');
const approverText = ref('');

watch(open, (opened) => {
  if (!opened) return;
  form.reset(empty());
  substituteText.value = '';
  approverText.value = '';
  idempotencyKey = `approvals:${globalThis.crypto.randomUUID()}`;
});

const substituteMatches = useApproverSearch(substituteText);
const approverMatches = useApproverSearch(approverText);
const substituteItems = computed(() => (substituteMatches.data ?? []).map(person => ({ value: person.personId, label: person.displayName })));
const approverItems = computed(() => (approverMatches.data ?? []).map(person => ({ value: person.personId, label: person.displayName })));
const typeItems = computed(() => props.requestTypes.map(type => ({ value: type.key, label: t(type.labelKey) })));

const command = useHuvelaCommand<ReturnType<typeof substituteInput>, SubstituteRow>('POST', '/api/huvela/ui/approvals/substitutes');

async function onSubmit() {
  const saved = await command.run(substituteInput(form.state), { idempotencyKey });
  if (!saved) {
    const known = command.fields.filter(field => field in form.state);
    form.clearErrors();
    if (known.length > 0) form.setServerErrors(Object.fromEntries(known.map(field => [field, command.message ?? ''])));
    else form.formError.value = command.message ?? '';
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
    :title="t('huvela.approvals.substitutes.form.title')"
    :form-id="form.id"
    :submit-label="t('huvela.approvals.substitutes.form.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.approvals.substitutes.form.intro') }}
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
        v-if="forOthers"
        name="approverPersonId"
        :label="t('huvela.approvals.substitutes.fields.approver')"
        :description="t('huvela.approvals.substitutes.fields.approver_help')"
      >
        <USelectMenu
          v-model="form.state.approverPersonId"
          v-model:search-term="approverText"
          class="w-full"
          value-key="value"
          ignore-filter
          :items="approverItems"
        />
      </UFormField>
      <UFormField
        name="substitutePersonId"
        :label="t('huvela.approvals.substitutes.fields.substitute')"
        required
      >
        <USelectMenu
          v-model="form.state.substitutePersonId"
          v-model:search-term="substituteText"
          class="w-full"
          value-key="value"
          ignore-filter
          :items="substituteItems"
        />
      </UFormField>
      <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
        <UFormField
          name="from"
          :label="t('huvela.approvals.substitutes.fields.from')"
          required
        >
          <UInput
            v-model="form.state.from"
            class="w-full"
            type="date"
          />
        </UFormField>
        <UFormField
          name="to"
          :label="t('huvela.approvals.substitutes.fields.to')"
          required
        >
          <UInput
            v-model="form.state.to"
            class="w-full"
            type="date"
          />
        </UFormField>
      </div>
      <UFormField
        name="requestTypes"
        :label="t('huvela.approvals.substitutes.fields.request_types')"
        :description="t('huvela.approvals.substitutes.fields.request_types_help')"
      >
        <USelectMenu
          v-model="form.state.requestTypes"
          class="w-full"
          value-key="value"
          multiple
          :items="typeItems"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.approvals.substitutes.fields.reason')"
        :hint="t('huvela.approvals.editor.optional')"
      >
        <UInput
          v-model="form.state.reason"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
