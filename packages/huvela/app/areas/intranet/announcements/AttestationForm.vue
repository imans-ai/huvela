<script setup lang="ts">
/**
 * Records that named reports were told about an announcement in person: the day, the place, the
 * language it was told in, and the people ticked one by one (never a whole Audience, never
 * oneself). It never confirms for them: their request stays pending, shows "told in person" and can
 * still be confirmed personally; each person is notified and may dispute it.
 */
import { computed, ref, watch } from 'vue';
import { bylineName, localeName } from '../publications/labels';
import { VARIANT_LOCALES } from '../publications/types';
import { useRecordAttestation } from './queries';
import type { FollowUpView } from './types';

const props = defineProps<{ view: FollowUpView; today: string }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const formId = 'intranet-attestation-form';
const formError = ref<string | null>(null);
const heldOn = ref('');
const place = ref('');
const language = ref<(typeof VARIANT_LOCALES)[number]>('pt-br');
const ticked = ref<string[]>([]);

/** Who may still be told: asked, not confirmed, not closed, not already told. */
const candidates = computed(() => props.view.people.filter(person => person.state !== 'confirmed' && person.state !== 'not_applicable' && person.state !== 'told_in_person'));

watch(open, (opened) => {
  if (!opened) return;
  heldOn.value = props.today;
  place.value = '';
  language.value = VARIANT_LOCALES.find(code => code === locale.value) ?? 'pt-br';
  ticked.value = [];
  formError.value = null;
});

const languageItems = computed(() => VARIANT_LOCALES.map(value => ({ value, label: localeName(value, t) })));
const record = useRecordAttestation();

function toggle(personId: string, on: boolean | 'indeterminate') {
  ticked.value = on === true ? [...ticked.value, personId] : ticked.value.filter(id => id !== personId);
}

async function onSubmit() {
  formError.value = null;
  const saved = await record.run({
    publicationId: props.view.publication.id,
    heldOn: heldOn.value,
    place: place.value.trim() || null,
    locale: language.value,
    personIds: ticked.value,
  });
  if (!saved) {
    formError.value = record.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.intranet.announcements.attest.title')"
    :form-id="formId"
    :submit-label="t('huvela.intranet.announcements.attest.submit')"
    :loading="record.pending"
    :dirty="ticked.length > 0"
  >
    <template #intro>
      {{ t('huvela.intranet.announcements.attest.intro', { title: view.publication.title }) }}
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
        name="heldOn"
        :label="t('huvela.intranet.announcements.attest.held_on')"
        required
      >
        <UInput
          v-model="heldOn"
          type="date"
          :max="today"
        />
      </UFormField>
      <UFormField
        name="place"
        :label="t('huvela.intranet.announcements.attest.place')"
        :description="t('huvela.intranet.announcements.attest.place_help')"
      >
        <UInput
          v-model="place"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="locale"
        :label="t('huvela.intranet.announcements.attest.language')"
        required
      >
        <USelect
          v-model="language"
          class="w-full"
          :items="languageItems"
        />
      </UFormField>
      <UFormField
        name="personIds"
        :label="t('huvela.intranet.announcements.attest.people')"
        :description="t('huvela.intranet.announcements.attest.people_help')"
        required
      >
        <p
          v-if="candidates.length === 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.intranet.announcements.attest.nobody') }}
        </p>
        <ul
          v-else
          class="flex flex-col gap-1"
        >
          <li
            v-for="person in candidates"
            :key="person.personId"
            class="flex min-h-11 items-center"
          >
            <UCheckbox
              :model-value="ticked.includes(person.personId)"
              :label="bylineName(person.label, t) ?? ''"
              @update:model-value="(value) => toggle(person.personId, value)"
            />
          </li>
        </ul>
      </UFormField>
    </form>
  </ImansFormSlideover>
</template>
