<script setup lang="ts">
/**
 * Adds a candidate to an Opening. The recruiter types the name as given and one contact; before
 * anything is created the form shows the people area's duplicate proposals (only Persons the
 * recruiter reaches, and a line when a contact matches someone they cannot open). The recruiter
 * picks the Person it is, or keeps a new one; nothing attaches by itself.
 */
import { computed, ref, watch } from 'vue';
import { newIdempotencyKey } from '../configuration';
import { useCandidacyCommands, useCandidateDuplicates } from './queries';
import type { CandidacyResult, DuplicateProposals } from './types';

const props = defineProps<{ openingId: string }>();
const emit = defineEmits<{ saved: [result: CandidacyResult] }>();
const open = defineModel<boolean>('open', { default: false });

/** The choice "a new Person" in the duplicates step (a radio value cannot be empty). */
const NEW_PERSON = 'new';
const ORIGINS = ['applied', 'sourced', 'referred', 'agency'] as const;

interface CandidateState {
  legalName: string;
  email: string;
  phone: string;
  origin: (typeof ORIGINS)[number];
  source: string;
}

const { t } = useI18n();
const formId = 'recruiting-candidate-form';
const state = ref<CandidateState>({ legalName: '', email: '', phone: '', origin: 'applied', source: '' });
const proposals = ref<DuplicateProposals | null>(null);
const choice = ref<string>(NEW_PERSON);
const checking = ref(false);
const formError = ref<string | null>(null);
let idempotencyKey = newIdempotencyKey();

const duplicates = useCandidateDuplicates();
const commands = useCandidacyCommands();

const originItems = computed(() => ORIGINS.map(origin => ({ value: origin, label: t(`huvela.recruiting.candidacies.origins.${origin}`) })));
const choiceItems = computed(() => [
  ...(proposals.value?.candidates ?? []).map(candidate => ({ value: candidate.personId, label: candidate.everydayName, description: t('huvela.recruiting.candidacies.add.match_score', { score: Math.round(candidate.score * 100) }) })),
  { value: NEW_PERSON, label: t('huvela.recruiting.candidacies.add.new_person'), description: t('huvela.recruiting.candidacies.add.new_person_help') },
]);
const reviewing = computed(() => proposals.value !== null && (proposals.value.candidates.length > 0 || proposals.value.unreachableMatch));

watch(open, (opened) => {
  if (!opened) return;
  state.value = { legalName: '', email: '', phone: '', origin: 'applied', source: '' };
  proposals.value = null;
  choice.value = NEW_PERSON;
  formError.value = null;
  idempotencyKey = newIdempotencyKey();
});

watch(() => [state.value.legalName, state.value.email, state.value.phone], () => {
  proposals.value = null;
});

async function onSubmit() {
  formError.value = null;
  const legalName = state.value.legalName.trim();
  if (legalName === '') {
    formError.value = t('huvela.recruiting.candidacies.errors.person_required');
    return;
  }
  const contact = { email: state.value.email.trim() || undefined, phone: state.value.phone.trim() || undefined };
  if (proposals.value === null) {
    checking.value = true;
    try {
      proposals.value = await duplicates({ openingId: props.openingId, legalName, ...contact });
    }
    catch {
      proposals.value = { candidates: [], unreachableMatch: false };
    }
    finally {
      checking.value = false;
    }
    if (reviewing.value) return;
  }
  const existing = choice.value !== NEW_PERSON ? choice.value : null;
  const saved = await commands.add.run({
    openingId: props.openingId,
    ...(existing ? { personId: existing } : { person: { legalName, email: contact.email ?? null, phone: contact.phone ?? null }, duplicatesReviewed: true }),
    origin: state.value.origin,
    source: state.value.source.trim() || null,
  }, { idempotencyKey });
  if (!saved) {
    formError.value = commands.add.message ?? null;
    return;
  }
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.recruiting.candidacies.add.title')"
    :form-id="formId"
    :submit-label="reviewing ? t('huvela.recruiting.candidacies.add.submit_reviewed') : t('huvela.recruiting.candidacies.add.submit')"
    :loading="checking || commands.add.pending"
    :dirty="state.legalName.trim() !== ''"
  >
    <template #intro>
      {{ t('huvela.recruiting.candidacies.add.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="legalName"
        :label="t('huvela.recruiting.candidacies.fields.legal_name')"
        :description="t('huvela.recruiting.candidacies.add.legal_name_help')"
        required
      >
        <UInput
          v-model="state.legalName"
          class="w-full"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        name="email"
        :label="t('huvela.recruiting.candidacies.fields.email')"
      >
        <UInput
          v-model="state.email"
          class="w-full"
          type="email"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        name="phone"
        :label="t('huvela.recruiting.candidacies.fields.phone')"
      >
        <UInput
          v-model="state.phone"
          class="w-full"
          type="tel"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        name="origin"
        :label="t('huvela.recruiting.candidacies.fields.origin')"
      >
        <USelect
          v-model="state.origin"
          class="w-full"
          :items="originItems"
        />
      </UFormField>
      <UFormField
        name="source"
        :label="t('huvela.recruiting.candidacies.fields.source')"
        :description="t('huvela.recruiting.candidacies.add.source_help')"
      >
        <UInput
          v-model="state.source"
          class="w-full"
        />
      </UFormField>
      <template v-if="reviewing">
        <UAlert
          icon="i-lucide-users"
          color="warning"
          variant="subtle"
          :title="t('huvela.recruiting.candidacies.add.duplicates_title')"
          :description="t('huvela.recruiting.candidacies.add.duplicates_description')"
        />
        <UAlert
          v-if="proposals?.unreachableMatch"
          icon="i-lucide-lock"
          color="neutral"
          variant="subtle"
          :description="t('huvela.recruiting.candidacies.add.unreachable_match')"
        />
        <URadioGroup
          v-model="choice"
          :legend="t('huvela.recruiting.candidacies.add.choice_legend')"
          :items="choiceItems"
        />
      </template>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
