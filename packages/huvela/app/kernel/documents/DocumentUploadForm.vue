<script setup lang="ts">
/**
 * Uploads a file in a slideover: to fulfil a request (`requestId`), as a new version of a Document
 * (`documentId`, with the reason a correction needs once a version was issued) or, with neither, as
 * the viewer's own new document of a type they choose (it waits for review). The file
 * is sent as base64; one over the server's limit is refused here before it is sent, and the server
 * reads the real type from the content.
 */
import { computed, ref, watch } from 'vue';
import { ACCEPTED_FILES, OWN_UPLOAD_TYPES, type UploadState, fileProblem, toBase64, uploadSchema } from './forms';
import { useFulfilRequest, useStoreVersion, useSubmitOwnDocument } from './queries';

const props = defineProps<{
  /** The request to fulfil. */
  requestId?: string;
  /** The Document to add a version to. */
  documentId?: string;
  /** The version of the request or Document last read; none for the viewer's own new document. */
  expectedVersion?: number;
  /** Whether a reason is asked for (a version that supersedes an issued one). */
  needsReason?: boolean;
}>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const initial = (): UploadState => ({ type: OWN_UPLOAD_TYPES[0], title: '', reason: '', expiresOn: '' });
const own = computed(() => !props.requestId && !props.documentId);
const typeItems = computed(() => OWN_UPLOAD_TYPES.map((type): { value: string; label: string } => ({ value: type, label: t(`huvela.documents.types.${type}`) })));
const form = useImansForm(uploadSchema, initial());
const files = ref<File | null | undefined>(null);
const fileError = ref<string | undefined>(undefined);

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  files.value = null;
  fileError.value = undefined;
});

const fulfil = useFulfilRequest(() => props.requestId ?? '');
const version = useStoreVersion(() => props.documentId ?? '');
const submitOwn = useSubmitOwnDocument();
const command = computed(() => (props.requestId ? fulfil : own.value ? submitOwn : version));

async function onSubmit() {
  fileError.value = undefined;
  form.formError.value = null;
  const chosen = files.value;
  const problem = fileProblem(chosen);
  if (problem !== null || !chosen) {
    fileError.value = t(`huvela.documents.upload.${problem ?? 'no_file'}`);
    return;
  }
  const content = toBase64(new Uint8Array(await chosen.arrayBuffer()));
  const body = {
    file: { name: chosen.name, content },
    ...(own.value && form.state.type ? { type: form.state.type } : {}),
    ...(!props.documentId && form.state.title ? { title: form.state.title } : {}),
    ...(props.documentId && form.state.reason ? { reason: form.state.reason } : {}),
    ...(form.state.expiresOn ? { expiresOn: form.state.expiresOn } : {}),
  };
  const saved = await command.value.run(body, props.expectedVersion === undefined ? {} : { expectedVersion: props.expectedVersion });
  if (!saved) {
    form.formError.value = command.value.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(requestId ? 'huvela.documents.upload.title_request' : own ? 'huvela.documents.upload.title_own' : 'huvela.documents.upload.title_version')"
    :form-id="form.id"
    :submit-label="t('huvela.documents.upload.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value || Boolean(files)"
  >
    <template #intro>
      {{ t(requestId ? 'huvela.documents.upload.intro_request' : own ? 'huvela.documents.upload.intro_own' : 'huvela.documents.upload.intro_version') }}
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
        name="file"
        :label="t('huvela.documents.upload.file')"
        :description="t('huvela.documents.upload.file_help')"
        :error="fileError"
        required
      >
        <UFileUpload
          v-model="files"
          class="w-full"
          :accept="ACCEPTED_FILES"
          layout="list"
          :label="t('huvela.documents.upload.drop')"
          :description="t('huvela.documents.upload.drop_help')"
        />
      </UFormField>
      <UFormField
        v-if="own"
        name="type"
        :label="t('huvela.documents.upload.type')"
        required
      >
        <USelect
          v-model="form.state.type"
          class="w-full"
          :items="typeItems"
        />
      </UFormField>
      <UFormField
        v-if="!documentId"
        name="title"
        :label="t('huvela.documents.upload.document_title')"
      >
        <UInput
          v-model="form.state.title"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="documentId"
        name="reason"
        :label="t('huvela.documents.upload.reason')"
        :description="t('huvela.documents.upload.reason_help')"
        :required="needsReason"
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UFormField
        name="expiresOn"
        :label="t('huvela.documents.upload.expires_on')"
        :description="t('huvela.documents.upload.expires_on_help')"
      >
        <UInput
          v-model="form.state.expiresOn"
          class="w-full"
          type="date"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
