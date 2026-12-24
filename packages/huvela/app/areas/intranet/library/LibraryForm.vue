<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { AudiencePicker, definitionOf, emptyDraft } from '../../../kernel/audience';
import { useHuvelaCommand } from '../../../kernel/screens';
import { useAccess } from '../../../kernel/access';
import AttachmentPicker from '../publications/AttachmentPicker.vue';
import { type PickedAttachment, attachmentInputs } from '../publications/attachments';
import { type Folder, type LibraryDetail, type LibraryRow, endpoint, key } from './model';

const props = defineProps<{ mode: 'folder' | 'item' | 'move'; folders?: readonly Folder[]; folder?: Folder; detail?: LibraryDetail; row?: LibraryRow }>();
const emit = defineEmits<{ saved: [id: string] }>();
const open = defineModel<boolean>('open', { default: false });
const { t, locale } = useI18n();
const { mayOpen } = useAccess();
const audience = ref(emptyDraft());
const audienceChange = ref(false);
const attachments = ref<PickedAttachment[]>([]);
const schema = z.object({ title: z.string().max(200), summary: z.string().max(4000), folderId: z.string(), kind: z.enum(['document', 'link', 'policy_reference']), legalEntityId: z.string(), steward: z.string(), unit: z.string(), reviewBy: z.string(), url: z.string(), policyId: z.string() });
function initial(): z.infer<typeof schema> {
  const revision = props.detail?.draft ?? props.detail?.current;
  const variant = revision?.variants.find(entry => entry.locale === locale.value);
  return {
    title: props.folder?.name ?? variant?.title ?? '', summary: variant?.summary ?? '', folderId: props.folder?.parentId ?? props.row?.folderId ?? '', kind: props.detail?.kind ?? 'document',
    legalEntityId: '', steward: '', unit: '', reviewBy: '', url: revision?.url ?? '', policyId: '',
  };
}
const form = useImansForm(schema, initial());
let attempt = '';
watch(open, (value) => {
  if (!value) return;
  form.reset(initial());
  audience.value = emptyDraft();
  audienceChange.value = false;
  attachments.value = [];
  attempt = globalThis.crypto.randomUUID();
});
const noParent = 'root';
const options = computed(() => [
  ...(props.mode === 'folder' ? [{ value: noParent, label: t(`${key}.folders`) }] : []),
  ...(props.folders ?? []).filter(folder => folder.id !== props.folder?.id).map(folder => ({ label: folder.name, value: folder.id })),
]);
const kinds = computed(() => (['document', 'link', 'policy_reference'] as const).map(value => ({ value, label: t(`${key}.kinds.${value}`) })));
const command = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', () => `${endpoint}/${props.mode}`);
async function save() {
  const s = form.state;
  const id = props.folder?.id ?? props.detail?.id ?? props.row?.id;
  const version = props.folder?.version ?? props.detail?.version ?? props.row?.version;
  const configuredAudience = audienceChange.value ? { audience: definitionOf(audience.value) } : {};
  const [upload] = attachmentInputs(attachments.value);
  const previous = (props.detail?.draft ?? props.detail?.current)?.variants ?? [];
  const result = await command.run(props.mode === 'folder'
    ? {
        ...(id ? { id } : {}), name: s.title, parentId: s.folderId && s.folderId !== noParent ? s.folderId : null, ...configuredAudience,
      }
    : props.mode === 'move'
      ? { id, folderId: s.folderId }
      : {
          ...(id ? { id } : { folderId: s.folderId, kind: s.kind, legalEntityId: s.legalEntityId, stewardPersonId: s.steward || null, stewardUnitId: s.unit || null, reviewBy: s.reviewBy || null, ...configuredAudience }),
          variants: [...previous.filter(variant => variant.locale !== locale.value), { locale: locale.value, title: s.title, summary: s.summary }],
          ...(upload && 'file' in upload ? upload : {}), ...(s.kind === 'link' ? { url: s.url } : {}), ...(!id && s.kind === 'policy_reference' ? { policyId: s.policyId } : {}),
        }, version ? { expectedVersion: version } : { idempotencyKey: attempt });
  if (!result) return;
  form.markSaved();
  open.value = false;
  emit('saved', result.id);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${key}.${mode === 'move' ? 'move' : mode === 'folder' ? 'save_folder' : 'edit_draft'}`)"
    :form-id="form.id"
    :submit-label="t(`${key}.save`)"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <UForm
      :id="form.id"
      :schema="schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <ImansFormError
        v-if="command.message"
        :message="command.message"
      />
      <UFormField
        v-if="mode !== 'move'"
        name="title"
        :label="t(`${key}.title`)"
        required
      >
        <UInput
          v-model="form.state.title"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="!detail"
        name="folderId"
        :label="t(`${key}.folder`)"
        :required="mode !== 'folder'"
      >
        <USelect
          v-model="form.state.folderId"
          :items="options"
          class="w-full"
        />
      </UFormField>
      <template v-if="mode === 'item'">
        <UFormField
          name="summary"
          :label="t(`${key}.summary`)"
        >
          <UTextarea
            v-model="form.state.summary"
            class="w-full"
          />
        </UFormField>
        <template v-if="!detail">
          <UFormField
            name="kind"
            :label="t(`${key}.kind`)"
            required
          >
            <USelect
              v-model="form.state.kind"
              :items="kinds"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="legalEntityId"
            :label="t(`${key}.entity`)"
            required
          >
            <UInput
              v-model="form.state.legalEntityId"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="steward"
            :label="t(`${key}.steward`)"
          >
            <UInput
              v-model="form.state.steward"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="unit"
            :label="t(`${key}.unit`)"
          >
            <UInput
              v-model="form.state.unit"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="reviewBy"
            :label="t(`${key}.review_by`)"
          >
            <UInput
              v-model="form.state.reviewBy"
              type="date"
              class="w-full"
            />
          </UFormField>
        </template>
        <AttachmentPicker
          v-if="form.state.kind === 'document'"
          v-model="attachments"
          :max="1"
          alt-text-required
          images-notice
        />
        <UFormField
          v-if="form.state.kind === 'link'"
          name="url"
          :label="t(`${key}.url`)"
          required
        >
          <UInput
            v-model="form.state.url"
            type="url"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="!detail && form.state.kind === 'policy_reference'"
          name="policyId"
          :label="t(`${key}.policy`)"
          required
        >
          <UInput
            v-model="form.state.policyId"
            class="w-full"
          />
        </UFormField>
      </template>
      <template v-if="!detail && mode !== 'move' && mayOpen('huvela.audiences.use')">
        <USwitch
          v-model="audienceChange"
          :label="t(`${key}.audience`)"
        />
        <AudiencePicker
          v-if="audienceChange"
          v-model="audience"
        />
      </template>
    </UForm>
  </ImansFormSlideover>
</template>
