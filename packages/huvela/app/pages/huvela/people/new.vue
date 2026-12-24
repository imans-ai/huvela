<script setup lang="ts">
/**
 * Creates a Person (`/huvela/people/new`): the civil identity and, optionally, one identifier. No
 * type or status is chosen: what the person is follows from what is recorded about them later (a
 * relationship, a candidacy). While the names and the birth date are typed, possible duplicates are
 * proposed with only what is needed to compare; a unique identifier another Person holds is a
 * conflict to review, and nothing is created.
 *
 * When `journeys` takes over hiring, the page offers to start a hiring for the new Person, on by
 * default: once the Person is created it opens a Hiring Case there and goes to it. Without
 * `journeys`, or with the switch off, the page goes to the new Person Record as before.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import {
  type DuplicateCandidate, FormerWorkerNotice, civilIdentityPayload, civilIdentitySchema, civilIdentityState, countryOptions, defaultScheme, identifierPayload,
  identifierState, placeFailure, useCreatePerson, useDraftDuplicates, useHandOverHiring, useHandoverOptions, useIdentifierSchemes,
} from '../../../areas/people';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.people.nav.people', to: '/huvela/people' }, { labelKey: 'huvela.people.breadcrumbs.new_person' }],
  permission: 'huvela.people.manage',
});

const { t, locale } = useI18n();
const format = useTimeFormat();
const schema = civilIdentitySchema.extend({
  scheme: z.string(),
  issuingCountry: z.string(),
  value: z.string().max(64),
});
const initial = { ...civilIdentityState(null), ...identifierState() };
const form = useImansForm(schema, initial);
useImansUnsavedChanges(form.isDirty);
const idempotencyKey = `people:${globalThis.crypto.randomUUID()}`;

const schemes = useIdentifierSchemes(() => (form.state.issuingCountry.length === 2 ? form.state.issuingCountry : null));
watch(() => schemes.data, (data) => {
  if (!data) return;
  if (!form.state.issuingCountry && data.country) form.state.issuingCountry = data.country;
  if (!data.schemes.some(scheme => scheme.code === form.state.scheme)) form.state.scheme = defaultScheme(data.schemes);
}, { immediate: true });
const schemeItems = computed(() => (schemes.data?.schemes ?? []).map(scheme => ({
  value: scheme.code,
  label: scheme.primary ? t('huvela.people.identity_persons.identifiers.primary_scheme', { scheme: t(scheme.labelKey) }) : t(scheme.labelKey),
})));
const countries = computed(() => countryOptions(locale.value));

const duplicates = useDraftDuplicates();
const candidates = ref<readonly DuplicateCandidate[]>([]);
let pause: ReturnType<typeof setTimeout> | undefined;
watch(() => [form.state.legalName, form.state.socialName, form.state.birthDate], () => {
  clearTimeout(pause);
  pause = setTimeout(async () => {
    if (form.state.legalName.trim().length < 3) {
      candidates.value = [];
      return;
    }
    const found = await duplicates.run({ draft: { legalName: form.state.legalName, socialName: form.state.socialName.trim() || null, birthDate: form.state.birthDate || null } });
    candidates.value = found?.candidates ?? [];
  }, 500);
});

const create = useCreatePerson();
const conflictWith = ref<string | null>(null);

const handover = useHandoverOptions();
const offersHiring = computed(() => handover.data?.hiring === true);
const startHiring = ref(true);
const createdId = ref('');
const hiring = useHandOverHiring(() => createdId.value);
const toast = useToast();

async function onSubmit() {
  const identifiers = form.state.value.trim() ? [identifierPayload({ ...form.state, validFrom: '', validTo: '', verified: false })] : [];
  const created = await create.run({ civilIdentity: civilIdentityPayload(form.state), identifiers }, { idempotencyKey });
  if (!created) {
    const fields = create.fields.map(field => field.replace(/^civilIdentity\./, '').replace(/^identifiers\.\d+\./, ''));
    const placed = placeFailure(fields, Object.keys(form.state));
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, create.message ?? ''])));
    if (placed.strip) form.formError.value = create.message ?? '';
    const other = create.failure?.params.personId;
    conflictWith.value = typeof other === 'string' ? other : null;
    return;
  }
  form.markSaved();
  if (offersHiring.value && startHiring.value) {
    createdId.value = created.id;
    const opened = await hiring.run({});
    if (opened) {
      await navigateTo(opened.to);
      return;
    }
    toast.add({ title: t('huvela.people.relationships_core.handover.hiring_failed'), description: hiring.message, color: 'error', icon: 'i-lucide-circle-alert' });
  }
  await navigateTo(`/huvela/people/${created.id}`);
}

const reasonsOf = (reasons: readonly string[]) => reasons.map(reason => t(`huvela.people.identity_persons.duplicates.reasons.${reason}`)).join(' · ');
</script>

<template>
  <ImansPage
    id="huvela-people-new"
    width="medium"
  >
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-10"
      @submit="onSubmit"
    >
      <ImansFormSection
        :title="t('huvela.people.identity_persons.new.names')"
        :description="t('huvela.people.identity_persons.new.names_description')"
      >
        <UFormField
          name="legalName"
          :label="t('huvela.people.identity_persons.fields.legal_name')"
          :description="t('huvela.people.identity_persons.fields.legal_name_help')"
          required
        >
          <UInput
            v-model="form.state.legalName"
            class="w-full"
            autocomplete="off"
          />
        </UFormField>
        <UFormField
          name="givenNames"
          :label="t('huvela.people.identity_persons.fields.given_names')"
          :hint="t('huvela.people.identity_persons.form.optional')"
        >
          <UInput
            v-model="form.state.givenNames"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="familyNames"
          :label="t('huvela.people.identity_persons.fields.family_names')"
          :hint="t('huvela.people.identity_persons.form.optional')"
        >
          <UInput
            v-model="form.state.familyNames"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="socialName"
          :label="t('huvela.people.identity_persons.fields.social_name')"
          :description="t('huvela.people.identity_persons.fields.social_name_help')"
          :hint="t('huvela.people.identity_persons.form.optional')"
        >
          <UInput
            v-model="form.state.socialName"
            class="w-full"
          />
        </UFormField>
      </ImansFormSection>
      <ImansFormSection :title="t('huvela.people.identity_persons.new.birth')">
        <UFormField
          name="birthDate"
          :label="t('huvela.people.identity_persons.fields.birth_date')"
          :hint="t('huvela.people.identity_persons.form.optional')"
        >
          <UInput
            v-model="form.state.birthDate"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="nationalities"
          :label="t('huvela.people.identity_persons.fields.nationalities')"
          :hint="t('huvela.people.identity_persons.form.optional')"
        >
          <USelectMenu
            v-model="form.state.nationalities"
            class="w-full"
            multiple
            value-key="value"
            :items="countries"
          />
        </UFormField>
      </ImansFormSection>
      <ImansFormSection
        :title="t('huvela.people.identity_persons.new.identifier')"
        :description="t('huvela.people.identity_persons.new.identifier_description')"
      >
        <UFormField
          name="issuingCountry"
          :label="t('huvela.people.identity_persons.fields.issuing_country')"
        >
          <USelectMenu
            v-model="form.state.issuingCountry"
            class="w-full"
            value-key="value"
            :items="countries"
          />
        </UFormField>
        <UFormField
          name="scheme"
          :label="t('huvela.people.identity_persons.fields.scheme')"
        >
          <USelect
            v-model="form.state.scheme"
            class="w-full"
            :items="schemeItems"
          />
        </UFormField>
        <UFormField
          name="value"
          :label="t('huvela.people.identity_persons.fields.value')"
          :hint="t('huvela.people.identity_persons.form.optional')"
        >
          <UInput
            v-model="form.state.value"
            class="w-full"
            autocomplete="off"
            spellcheck="false"
          />
        </UFormField>
      </ImansFormSection>
      <ImansFormSection
        v-if="offersHiring"
        :title="t('huvela.people.relationships_core.handover.hiring_title')"
        :description="t('huvela.people.relationships_core.handover.hiring_description')"
      >
        <USwitch
          v-model="startHiring"
          :label="t('huvela.people.relationships_core.handover.hiring_switch')"
        />
      </ImansFormSection>
      <section
        v-if="candidates.length > 0"
        class="flex flex-col gap-3"
        aria-live="polite"
      >
        <ImansSectionHeader
          :title="t('huvela.people.identity_persons.duplicates.draft_title')"
          :description="t('huvela.people.identity_persons.duplicates.draft_description')"
        />
        <FormerWorkerNotice
          :person-ids="candidates.map(candidate => candidate.personId)"
          @rehire="worker => navigateTo({ path: `/huvela/people/${worker.personId}`, query: { tab: 'relationships-core.employment' } })"
        />
        <ul class="flex flex-col">
          <li
            v-for="candidate in candidates"
            :key="candidate.personId"
            class="flex flex-wrap items-center justify-between gap-2 border-b border-default py-3 last:border-b-0"
          >
            <div class="flex min-w-0 flex-col gap-1">
              <ULink
                :to="`/huvela/people/${candidate.personId}`"
                target="_blank"
                class="font-medium text-highlighted"
              >
                {{ candidate.everydayName }}
              </ULink>
              <span class="text-sm text-muted">
                {{ reasonsOf(candidate.reasons) }}
                <template v-if="candidate.birthDate">
                  · {{ t('huvela.people.identity_persons.duplicates.born', { date: format.date(candidate.birthDate) }) }}
                </template>
              </span>
            </div>
          </li>
        </ul>
      </section>
      <ImansFormError :message="form.formError.value" />
      <ULink
        v-if="conflictWith"
        :to="`/huvela/people/${conflictWith}`"
        class="text-sm"
      >
        {{ t('huvela.people.identity_persons.identifiers.open_conflict') }}
      </ULink>
    </UForm>
    <template #footer>
      <ImansStickyBar
        :form-id="form.id"
        :dirty-count="form.dirtyCount.value"
        :saving="create.pending || hiring.pending"
        :submit-label="offersHiring && startHiring ? t('huvela.people.relationships_core.handover.hiring_submit') : t('huvela.people.identity_persons.new.submit')"
        @cancel="navigateTo('/huvela/people')"
      />
    </template>
  </ImansPage>
</template>
