<script setup lang="ts">
/**
 * The policy of one document type, in a slideover: whom it is about, its data class and retention
 * rule, whether its expiry is tracked and how many days ahead a renewal is asked for, the
 * Acceptance level, who uploads, who reads and the personal-data group it is the evidence of.
 * Saving sends the version read (`0` while the type follows the pack's default).
 */
import { computed, ref, watch } from 'vue';
import { useSaveDocumentPolicy } from './queries';
import { ACCEPTANCE_LEVELS, DOCUMENT_CLASSES, DOCUMENT_SUBJECTS, type PolicyView, READERS, type Reader, UPLOADERS, type Uploader, labelOr } from './types';

const props = defineProps<{ policy: PolicyView | null }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

interface PolicyState {
  subject: string;
  dataClass: string;
  retentionRule: string;
  tracksExpiry: boolean;
  expiryLeadDays: string;
  acceptanceLevel: string;
  uploadedBy: string[];
  readBy: string[];
  evidences: string;
}

/** A choice of a select or checkbox group; the value is a plain string so the form state stays `string`. */
interface SelectItem {
  readonly value: string;
  readonly label: string;
}

const NONE = 'none';
const { t } = useI18n();
const KEY = 'huvela.people.requirements_documents.policies';
const formId = 'requirements-documents-policy';
const save = useSaveDocumentPolicy();
const formError = ref<string | null>(null);
const state = ref<PolicyState>({ subject: 'person', dataClass: 'personal_identity', retentionRule: 'labour.records', tracksExpiry: false, expiryLeadDays: '', acceptanceLevel: NONE, uploadedBy: [], readBy: [], evidences: '' });

watch(open, (opened) => {
  if (!opened || !props.policy) return;
  const policy = props.policy;
  state.value = {
    subject: policy.subject,
    dataClass: policy.dataClass,
    retentionRule: policy.retentionRule,
    tracksExpiry: policy.tracksExpiry,
    expiryLeadDays: policy.expiryLeadDays === null ? '' : String(policy.expiryLeadDays),
    acceptanceLevel: policy.acceptanceLevel ?? NONE,
    uploadedBy: [...policy.uploadedBy],
    readBy: [...policy.readBy],
    evidences: policy.evidences ?? '',
  };
  formError.value = null;
});

const title = computed(() => (props.policy ? labelOr(key => t(key), props.policy.labelKey ?? `huvela.documents.types.${props.policy.type}`, props.policy.type) : ''));
const subjects = computed((): SelectItem[] => DOCUMENT_SUBJECTS.map(value => ({ value, label: t(`${KEY}.subjects.${value}`) })));
const classes = computed((): SelectItem[] => DOCUMENT_CLASSES.map(value => ({ value, label: t(`huvela.access.classes.${value}`) })));
const levels = computed((): SelectItem[] => [{ value: NONE, label: t(`${KEY}.no_acceptance`) }, ...ACCEPTANCE_LEVELS.map(value => ({ value, label: t(`huvela.acceptance.levels.${value}`) }))]);
const uploaders = computed((): SelectItem[] => UPLOADERS.map(value => ({ value, label: t(`${KEY}.uploaders.${value}`) })));
const readers = computed((): SelectItem[] => READERS.map(value => ({ value, label: t(`${KEY}.readers.${value}`) })));

const isUploader = (value: string): value is Uploader => (UPLOADERS as readonly string[]).includes(value);
const isReader = (value: string): value is Reader => (READERS as readonly string[]).includes(value);
const isSubject = (value: string): value is PolicyView['subject'] => (DOCUMENT_SUBJECTS as readonly string[]).includes(value);

async function onSubmit() {
  const policy = props.policy;
  if (!policy) return;
  const lead = state.value.expiryLeadDays.trim();
  const saved = await save.run({
    type: policy.type,
    subject: isSubject(state.value.subject) ? state.value.subject : 'person',
    dataClass: state.value.dataClass,
    retentionRule: state.value.retentionRule.trim(),
    tracksExpiry: state.value.tracksExpiry,
    expiryLeadDays: state.value.tracksExpiry && lead ? Number(lead) : null,
    acceptanceLevel: state.value.acceptanceLevel === NONE ? null : state.value.acceptanceLevel,
    uploadedBy: state.value.uploadedBy.filter(isUploader),
    readBy: state.value.readBy.filter(isReader),
    evidences: state.value.evidences.trim() || null,
  }, { expectedVersion: policy.version });
  if (!saved) {
    formError.value = save.message ?? null;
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
    :submit-label="t(`${KEY}.save`)"
    :loading="save.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t(`${KEY}.form_intro`) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="subject"
        :label="t(`${KEY}.fields.subject`)"
        required
      >
        <USelect
          v-model="state.subject"
          :items="subjects"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="dataClass"
        :label="t(`${KEY}.fields.data_class`)"
        :description="t(`${KEY}.fields.data_class_help`)"
        required
      >
        <USelect
          v-model="state.dataClass"
          :items="classes"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="retentionRule"
        :label="t(`${KEY}.fields.retention_rule`)"
        required
      >
        <UInput
          v-model="state.retentionRule"
          class="w-full"
          autocomplete="off"
          spellcheck="false"
        />
      </UFormField>
      <UFormField name="tracksExpiry">
        <USwitch
          v-model="state.tracksExpiry"
          :label="t(`${KEY}.fields.tracks_expiry`)"
        />
      </UFormField>
      <UFormField
        v-if="state.tracksExpiry"
        name="expiryLeadDays"
        :label="t(`${KEY}.fields.expiry_lead_days`)"
        :hint="t(`${KEY}.fields.optional`)"
      >
        <UInput
          v-model="state.expiryLeadDays"
          type="number"
          min="0"
          max="365"
          class="w-full @3xl:w-40"
        />
      </UFormField>
      <UFormField
        name="acceptanceLevel"
        :label="t(`${KEY}.fields.acceptance_level`)"
      >
        <USelect
          v-model="state.acceptanceLevel"
          :items="levels"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="uploadedBy"
        :label="t(`${KEY}.fields.uploaded_by`)"
        required
      >
        <UCheckboxGroup
          v-model="state.uploadedBy"
          :items="uploaders"
        />
      </UFormField>
      <UFormField
        name="readBy"
        :label="t(`${KEY}.fields.read_by`)"
      >
        <UCheckboxGroup
          v-model="state.readBy"
          :items="readers"
        />
      </UFormField>
      <UFormField
        name="evidences"
        :label="t(`${KEY}.fields.evidences`)"
        :description="t(`${KEY}.fields.evidences_help`)"
        :hint="t(`${KEY}.fields.optional`)"
      >
        <UInput
          v-model="state.evidences"
          class="w-full"
          autocomplete="off"
          spellcheck="false"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
