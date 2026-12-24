<script setup lang="ts">
/**
 * Asks for Feedback: about oneself, or, from My team, about a report the viewer manages today. One
 * to ten colleagues, an optional prompt, and a due date (two weeks unless another is chosen). Each
 * invitee may answer, decline or let it expire; answers about oneself stay between the colleague
 * and the viewer, answers about a report include the manager by default.
 */
import { computed, ref, watch } from 'vue';
import { PersonPicker } from '../../people';
import { useFeedbackSend } from './queries';
import { MAX_INVITEES, PROMPT_MAX, type RequestView } from './types';

const props = withDefaults(defineProps<{
  /** The reports the viewer may ask about (My team); none: the request is about the viewer. */
  reports?: readonly { readonly personId: string; readonly relationshipId: string; readonly name: string | null }[] | null;
}>(), { reports: null });
const emit = defineEmits<{ requested: [request: RequestView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const toast = useToast();
const formId = 'performance-feedback-request';
const { request } = useFeedbackSend();
const subject = ref<string>('');
const invitees = ref<{ personId: string; name: string }[]>([]);
const picked = ref<string | null>(null);
const prompt = ref('');
const dueOn = ref('');
const formError = ref<string | null>(null);
const idempotencyKey = ref('');

const aboutReport = computed(() => props.reports !== null);
const reportItems = computed(() => (props.reports ?? []).map(entry => ({ value: entry.relationshipId, label: entry.name ?? t('huvela.performance.feedback.card.someone') })));
const full = computed(() => invitees.value.length >= MAX_INVITEES);

watch(open, (opened) => {
  if (!opened) return;
  subject.value = props.reports?.[0]?.relationshipId ?? '';
  invitees.value = [];
  picked.value = null;
  prompt.value = '';
  dueOn.value = '';
  formError.value = null;
  idempotencyKey.value = crypto.randomUUID();
});

function add(item: { personId: string; name: string } | null) {
  if (item && !invitees.value.some(entry => entry.personId === item.personId) && !full.value) invitees.value = [...invitees.value, { personId: item.personId, name: item.name }];
  picked.value = null;
}

function remove(personId: string) {
  invitees.value = invitees.value.filter(entry => entry.personId !== personId);
}

async function onSubmit() {
  const report = (props.reports ?? []).find(entry => entry.relationshipId === subject.value) ?? null;
  if (aboutReport.value && !report) {
    formError.value = t('huvela.performance.feedback.request.subject_required');
    return;
  }
  if (invitees.value.length === 0) {
    formError.value = t('huvela.performance.feedback.errors.invitee_count', { max: MAX_INVITEES });
    return;
  }
  const done = await request.run({
    subjectPersonId: report?.personId ?? null,
    subjectRelationshipId: report?.relationshipId ?? null,
    inviteePersonIds: invitees.value.map(entry => entry.personId),
    prompt: prompt.value.trim() || null,
    dueOn: dueOn.value || null,
  }, { idempotencyKey: idempotencyKey.value });
  if (!done) {
    formError.value = request.message ?? null;
    return;
  }
  open.value = false;
  toast.add({ title: t('huvela.performance.feedback.request.done'), color: 'success', icon: 'i-lucide-check' });
  emit('requested', done);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="aboutReport ? t('huvela.performance.feedback.request.title_report') : t('huvela.performance.feedback.request.title')"
    :form-id="formId"
    :submit-label="t('huvela.performance.feedback.request.submit')"
    :loading="request.pending"
    :dirty="invitees.length > 0 || prompt.length > 0"
  >
    <template #intro>
      {{ aboutReport ? t('huvela.performance.feedback.request.intro_report') : t('huvela.performance.feedback.request.intro') }}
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
        v-if="aboutReport"
        name="subjectPersonId"
        :label="t('huvela.performance.feedback.request.subject')"
        required
      >
        <USelect
          v-model="subject"
          :items="reportItems"
          :placeholder="t('huvela.performance.feedback.request.subject_placeholder')"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="inviteePersonIds"
        :label="t('huvela.performance.feedback.request.invitees')"
        :description="t('huvela.performance.feedback.request.invitees_help', { max: MAX_INVITEES })"
        required
      >
        <div class="flex flex-col gap-2">
          <PersonPicker
            v-model="picked"
            :label="t('huvela.performance.feedback.request.invitees')"
            :disabled="full"
            @select="add"
          />
          <ul
            v-if="invitees.length > 0"
            class="flex flex-wrap gap-2"
          >
            <li
              v-for="entry in invitees"
              :key="entry.personId"
              class="flex items-center gap-1 rounded-md border border-default ps-3"
            >
              <span class="text-sm">{{ entry.name }}</span>
              <ImansIconButton
                icon="i-lucide-x"
                :label="t('huvela.performance.feedback.request.remove', { name: entry.name })"
                variant="ghost"
                @click="remove(entry.personId)"
              />
            </li>
          </ul>
        </div>
      </UFormField>
      <UFormField
        name="prompt"
        :label="t('huvela.performance.feedback.request.prompt')"
        :description="t('huvela.performance.feedback.request.prompt_help')"
      >
        <UTextarea
          v-model="prompt"
          class="w-full"
          :rows="3"
          :maxlength="PROMPT_MAX"
        />
      </UFormField>
      <UFormField
        name="dueOn"
        :label="t('huvela.performance.feedback.request.due')"
        :description="t('huvela.performance.feedback.request.due_help')"
      >
        <UInput
          v-model="dueOn"
          type="date"
          class="w-full"
        />
      </UFormField>
    </form>
  </ImansFormSlideover>
</template>
