<script setup lang="ts">
/**
 * Writes a Feedback: to a colleague chosen in the Directory, or as the answer to an invitation, or
 * an edit of one's own item before it is opened. A framework (plain text, SBI: situation,
 * behaviour, impact; start, stop, continue), the text in its parts, an optional Competency, and who
 * will read it: the recipient alone (the default) or also their manager today, named before
 * sending. A recipient with two relationships says which one it is about. The form warns against
 * sensitive matters; nothing classifies text automatically.
 */
import { computed, ref, watch } from 'vue';
import { PersonPicker } from '../../people';
import { useScreensFetch } from '../../../kernel/screens';
import { audienceOf, bodyToSend, draftProblem, textIn } from './model';
import { useFeedbackCommands, useFeedbackOptions, useFeedbackSend } from './queries';
import {
  FEEDBACK_FRAMEWORKS, FEEDBACK_VISIBILITIES, FRAMEWORK_PARTS, type FeedbackFramework, type FeedbackItem, type FeedbackVisibility, type InvitedView, PART_MAX,
  type RecipientView,
} from './types';

const props = withDefaults(defineProps<{
  /** The invitation this Feedback answers: its subject is the recipient. */
  invitation?: InvitedView | null;
  /** The viewer's own item to edit (still unopened). */
  editing?: FeedbackItem | null;
}>(), { invitation: null, editing: null });
const emit = defineEmits<{ sent: [item: FeedbackItem] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const toast = useToast();
const fetcher = useScreensFetch();
const formId = 'performance-feedback-composer';
const options = useFeedbackOptions();
const { send } = useFeedbackSend();
const edit = useFeedbackCommands(() => props.editing?.id ?? '').edit;

const picked = ref<string | null>(null);
const personId = ref<string | null>(null);
const recipient = ref<RecipientView | null>(null);
const framework = ref<FeedbackFramework>('none');
const draft = ref<Record<string, string>>({});
const visibility = ref<FeedbackVisibility>('recipient');
const relationshipId = ref<string>('');
const competency = ref<string>('');
const formError = ref<string | null>(null);
const idempotencyKey = ref('');

/** The radio groups' models narrowed to the codes they offer. */
const chosenFramework = computed<FeedbackFramework>(() => FEEDBACK_FRAMEWORKS.find(code => code === framework.value) ?? 'none');
const chosenVisibility = computed<FeedbackVisibility>(() => FEEDBACK_VISIBILITIES.find(code => code === visibility.value) ?? 'recipient');
const fixed = computed(() => props.invitation?.subject ?? props.editing?.recipient ?? null);
const title = computed(() => {
  if (props.editing) return t('huvela.performance.feedback.composer.edit_title');
  if (props.invitation) return t('huvela.performance.feedback.composer.answer_title', { name: props.invitation.subject.name ?? t('huvela.performance.feedback.card.someone') });
  return t('huvela.performance.feedback.composer.title');
});
const pending = computed(() => send.pending || edit.pending);
const frameworkItems = computed(() => FEEDBACK_FRAMEWORKS.map(code => ({ value: code, label: t(`huvela.performance.feedback.frameworks.${code}`), description: t(`huvela.performance.feedback.frameworks_help.${code}`) })));
const competencyItems = computed(() => [
  { value: 'none', label: t('huvela.performance.feedback.composer.no_competency') },
  ...(options.data?.competencies ?? []).map(entry => ({ value: entry.versionId, label: textIn(entry.name, locale.value) })),
]);
const audience = computed(() => audienceOf(recipient.value, chosenVisibility.value, relationshipId.value || null));
const visibilityItems = computed(() => FEEDBACK_VISIBILITIES.map(code => ({ value: code, label: t(`huvela.performance.feedback.visibility.${code}`) })));
const relationshipItems = computed(() => (recipient.value?.relationships ?? []).map((entry, index) => ({
  value: entry.relationshipId,
  label: entry.manager?.name
    ? t('huvela.performance.feedback.composer.relationship_with_manager', { number: index + 1, manager: entry.manager.name })
    : t('huvela.performance.feedback.composer.relationship_without_manager', { number: index + 1 }),
})));
const audienceLine = computed(() => {
  const name = audience.value.recipient ?? t('huvela.performance.feedback.card.someone');
  if (chosenVisibility.value === 'recipient') return t('huvela.performance.feedback.composer.reads_recipient', { name });
  if (audience.value.needsRelationship) return t('huvela.performance.feedback.composer.choose_relationship');
  if (!audience.value.manager) return t('huvela.performance.feedback.composer.reads_no_manager', { name });
  return t('huvela.performance.feedback.composer.reads_manager', { name, manager: audience.value.manager });
});

async function loadRecipient(id: string | null) {
  recipient.value = null;
  relationshipId.value = '';
  if (!id) return;
  try {
    recipient.value = await fetcher(`/api/huvela/ui/performance/feedback/recipients/${encodeURIComponent(id)}`) as RecipientView;
  }
  catch {
    recipient.value = null;
  }
}

watch(open, (opened) => {
  if (!opened) return;
  const item = props.editing;
  picked.value = null;
  personId.value = fixed.value?.personId ?? null;
  framework.value = item?.framework ?? 'none';
  draft.value = { ...(item?.body ?? {}) };
  visibility.value = item?.visibility ?? props.invitation?.answerVisibility ?? 'recipient';
  competency.value = item?.competency?.versionId ?? 'none';
  formError.value = null;
  idempotencyKey.value = crypto.randomUUID();
  void loadRecipient(personId.value).then(() => {
    if (item?.recipient.relationshipId) relationshipId.value = item.recipient.relationshipId;
  });
});

function setPart(part: string, value: unknown) {
  draft.value = { ...draft.value, [part]: typeof value === 'string' ? value : '' };
}

function choose(item: { personId: string } | null) {
  personId.value = item?.personId ?? null;
  void loadRecipient(personId.value);
}

async function onSubmit() {
  if (!personId.value) {
    formError.value = t('huvela.performance.feedback.composer.recipient_required');
    return;
  }
  const problem = draftProblem(chosenFramework.value, draft.value);
  if (problem) {
    formError.value = t(`huvela.performance.feedback.errors.${problem}`);
    return;
  }
  if (audience.value.needsRelationship) {
    formError.value = t('huvela.performance.feedback.errors.relationship_required');
    return;
  }
  const input = {
    framework: chosenFramework.value,
    body: bodyToSend(chosenFramework.value, draft.value),
    visibility: chosenVisibility.value,
    recipientRelationshipId: relationshipId.value || null,
    competencyVersionId: competency.value === 'none' ? null : competency.value,
  };
  const saved = props.editing
    ? await edit.run(input, { expectedVersion: props.editing.version })
    : await send.run({ ...input, recipientPersonId: props.invitation ? null : personId.value, invitationId: props.invitation?.id ?? null }, { idempotencyKey: idempotencyKey.value });
  if (!saved) {
    formError.value = (props.editing ? edit.message : send.message) ?? null;
    return;
  }
  open.value = false;
  toast.add({ title: props.editing ? t('huvela.performance.feedback.composer.saved') : t('huvela.performance.feedback.composer.sent'), color: 'success', icon: 'i-lucide-check' });
  emit('sent', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="title"
    :form-id="formId"
    :submit-label="editing ? t('huvela.performance.feedback.composer.save') : t('huvela.performance.feedback.composer.send')"
    :loading="pending"
    :dirty="Object.values(draft).some(text => text.trim().length > 0)"
  >
    <template #intro>
      {{ invitation?.prompt ?? t('huvela.performance.feedback.composer.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <ImansFormError
        v-if="formError"
        :message="formError"
      />
      <UFormField
        name="recipientPersonId"
        :label="t('huvela.performance.feedback.composer.recipient')"
        required
      >
        <p
          v-if="fixed"
          class="text-sm text-highlighted"
        >
          {{ fixed.name ?? t('huvela.performance.feedback.card.someone') }}
        </p>
        <PersonPicker
          v-else
          v-model="picked"
          :label="t('huvela.performance.feedback.composer.recipient')"
          @select="choose"
        />
      </UFormField>
      <p
        v-if="recipient && !recipient.hasAccount"
        class="text-sm text-muted"
      >
        {{ t('huvela.performance.feedback.composer.no_account', { name: recipient.name ?? t('huvela.performance.feedback.card.someone') }) }}
      </p>
      <UFormField
        name="framework"
        :label="t('huvela.performance.feedback.composer.framework')"
      >
        <URadioGroup
          v-model="framework"
          :items="frameworkItems"
        />
      </UFormField>
      <UFormField
        v-for="part in FRAMEWORK_PARTS[chosenFramework]"
        :key="`${chosenFramework}-${part}`"
        :name="`body.${part}`"
        :label="t(`huvela.performance.feedback.parts.${part}`)"
        :description="t(`huvela.performance.feedback.parts_help.${part}`)"
        :required="chosenFramework === 'none' || (chosenFramework === 'sbi' && part === 'behaviour')"
      >
        <UTextarea
          :model-value="draft[part] ?? ''"
          class="w-full"
          :rows="3"
          :maxlength="PART_MAX"
          @update:model-value="value => setPart(part, value)"
        />
      </UFormField>
      <p class="text-sm text-muted">
        {{ t('huvela.performance.feedback.composer.sensitive') }}
      </p>
      <UFormField
        v-if="competencyItems.length > 1"
        name="competencyVersionId"
        :label="t('huvela.performance.feedback.composer.competency')"
      >
        <USelect
          v-model="competency"
          :items="competencyItems"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="visibility"
        :label="t('huvela.performance.feedback.composer.visibility')"
      >
        <URadioGroup
          v-model="visibility"
          :items="visibilityItems"
        />
      </UFormField>
      <UFormField
        v-if="chosenVisibility === 'recipient_and_manager' && recipient && recipient.relationships.length > 1"
        name="recipientRelationshipId"
        :label="t('huvela.performance.feedback.composer.relationship')"
        required
      >
        <USelect
          v-model="relationshipId"
          :items="relationshipItems"
          :placeholder="t('huvela.performance.feedback.composer.relationship_placeholder')"
          class="w-full"
        />
      </UFormField>
      <p
        class="rounded-md border border-default p-3 text-sm text-default"
        role="status"
      >
        {{ audienceLine }}
      </p>
    </form>
  </ImansFormSlideover>
</template>
