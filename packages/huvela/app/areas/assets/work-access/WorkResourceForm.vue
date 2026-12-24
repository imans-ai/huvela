<script setup lang="ts">
/**
 * Creates or edits a Work Resource: its name and kind, its ordered levels (one per line, lowest
 * first), who approves a request, the review interval. Huvela's own Grants are not Work Resources;
 * no credential is ever recorded.
 */
import { ref, watch } from 'vue';
import { PersonPicker } from '../../people';
import { useWorkAccessCommands } from './queries';
import { APPROVALS, type Approval, RESOURCE_KINDS, type WorkResourceRow } from './types';

const props = withDefaults(defineProps<{ resource?: WorkResourceRow | null }>(), { resource: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'assets-work-resource-form';
const formError = ref<string | null>(null);
const name = ref('');
const kind = ref<WorkResourceRow['kind']>('application');
const levels = ref('');
const approval = ref<Approval>('none');
const interval = ref<number>();
const ownerPersonId = ref<string | null>(null);
const custodianPersonId = ref<string | null>(null);
const active = ref(true);

watch(open, (opened) => {
  if (!opened) return;
  name.value = props.resource?.name ?? '';
  kind.value = props.resource?.kind ?? 'application';
  levels.value = (props.resource?.levels ?? []).map(level => level.label).join('\n');
  approval.value = props.resource?.approval ?? 'none';
  interval.value = props.resource?.reviewIntervalDays ?? undefined;
  ownerPersonId.value = props.resource?.ownerPersonId ?? null;
  custodianPersonId.value = props.resource?.custodianPersonId ?? null;
  active.value = props.resource?.active ?? true;
  formError.value = null;
});

const kindItems = RESOURCE_KINDS.map(value => ({ value, label: t(`huvela.assets.work_access.resource_kinds.${value}`) }));
const approvalItems = APPROVALS.map(value => ({ value, label: t(`huvela.assets.work_access.approvals.${value}`) }));
const { saveResource } = useWorkAccessCommands();

/** A level's code from its label: kept from the resource when the label did not change. */
function codeOf(label: string, index: number): string {
  const kept = props.resource?.levels.find(level => level.label === label);
  if (kept) return kept.code;
  const slug = label.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return slug || `level_${index + 1}`;
}

async function onSubmit() {
  const labels = levels.value.split('\n').map(line => line.trim()).filter(Boolean);
  const input = {
    ...(props.resource ? { id: props.resource.id } : {}),
    name: name.value.trim(),
    kind: kind.value,
    levels: (labels.length > 0 ? labels : [t('huvela.assets.work_access.form.standard_level')]).map((label, index) => ({ code: codeOf(label, index), label })),
    approval: approval.value,
    reviewIntervalDays: interval.value ?? null,
    ownerPersonId: ownerPersonId.value,
    custodianPersonId: custodianPersonId.value,
    active: active.value,
    ...(props.resource ? { legalEntityIds: props.resource.legalEntityIds, provisionerKey: props.resource.provisionerKey } : {}),
  };
  const saved = props.resource ? await saveResource.run(input, { expectedVersion: props.resource.version }) : await saveResource.run(input);
  if (!saved) {
    formError.value = saveResource.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="resource ? t('huvela.assets.work_access.resource_form.edit_title') : t('huvela.assets.work_access.resource_form.create_title')"
    :form-id="formId"
    :submit-label="resource ? t('huvela.assets.equipment.form.save') : t('huvela.assets.equipment.form.create')"
    :loading="saveResource.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.assets.work_access.resource_form.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="name"
        :label="t('huvela.assets.equipment.fields.name')"
        required
      >
        <UInput
          v-model="name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="kind"
        :label="t('huvela.assets.work_access.fields.kind')"
        required
      >
        <USelect
          v-model="kind"
          class="w-full"
          :items="kindItems"
        />
      </UFormField>
      <UFormField
        name="levels"
        :label="t('huvela.assets.work_access.fields.levels')"
        :description="t('huvela.assets.work_access.resource_form.levels_help')"
      >
        <UTextarea
          v-model="levels"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UFormField
        name="approval"
        :label="t('huvela.assets.work_access.fields.approval')"
      >
        <USelect
          v-model="approval"
          class="w-full"
          :items="approvalItems"
        />
      </UFormField>
      <UFormField
        name="reviewIntervalDays"
        :label="t('huvela.assets.work_access.fields.review_interval')"
        :hint="t('huvela.assets.equipment.form.optional')"
      >
        <UInputNumber
          v-model="interval"
          :min="7"
          :max="730"
        />
      </UFormField>
      <PersonPicker
        v-model="ownerPersonId"
        :label="t('huvela.assets.work_access.fields.owner')"
        :placeholder="t('huvela.assets.work_access.fields.owner')"
      />
      <PersonPicker
        v-model="custodianPersonId"
        :label="t('huvela.assets.work_access.fields.custodian')"
        :placeholder="t('huvela.assets.work_access.fields.custodian')"
      />
      <UCheckbox
        v-model="active"
        :label="t('huvela.assets.equipment.fields.active')"
      />
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
