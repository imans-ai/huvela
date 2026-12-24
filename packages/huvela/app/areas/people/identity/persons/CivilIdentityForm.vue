<script setup lang="ts">
/**
 * Changes or corrects a Person's civil identity in a slideover. A Change holds from its date (a name
 * change after a marriage); a Correction replaces what was recorded from a date, keeps the earlier
 * value as history and needs a reason. Birth data and parents' names change only by Correction, so
 * they are read-only for a Change. The form sends the Person's version: a concurrent change is a
 * conflict, not an overwrite.
 */
import { computed, ref, watch } from 'vue';
import { useCatalogOptions } from '../../../../kernel/catalog';
import { type CivilIdentityState, civilIdentityPayload, civilIdentitySchema, civilIdentityState, countryOptions } from './forms';
import { useChangeCivilIdentity } from './queries';
import { type CivilIdentityEntry, SEX_IN_DOCUMENTS, placeFailure } from './types';

const props = defineProps<{ personId: string; entry: CivilIdentityEntry | null; version: number; today: string }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const form = useImansForm(civilIdentitySchema, civilIdentityState(props.entry));
const kind = ref<'change' | 'correction'>('change');
const from = ref(props.today);
const reason = ref('');

watch(open, (opened) => {
  if (!opened) return;
  form.reset(civilIdentityState(props.entry));
  kind.value = 'change';
  from.value = props.today;
  reason.value = '';
});

watch(kind, (value) => {
  from.value = value === 'correction' ? props.entry?.from ?? props.today : props.today;
});

const change = useChangeCivilIdentity(() => props.personId);
const marital = useCatalogOptions('people.marital_status');
const education = useCatalogOptions('people.education_level');
const countries = computed(() => countryOptions(locale.value));
const sexItems = computed(() => SEX_IN_DOCUMENTS.map((value): { value: string; label: string } => ({ value, label: t(`huvela.people.identity_persons.sex.${value}`) })));
const kindItems = computed(() => (['change', 'correction'] as const).map(value => ({
  value,
  label: t(`huvela.people.identity_persons.civil.kinds.${value}`),
  description: t(`huvela.people.identity_persons.civil.kinds.${value}_help`),
})));
const correctionOnly = computed(() => kind.value === 'change');

async function onSubmit() {
  const saved = await change.run({ kind: kind.value, from: from.value, values: civilIdentityPayload(form.state as CivilIdentityState), reason: reason.value.trim() || null }, { expectedVersion: props.version });
  if (!saved) {
    const placed = placeFailure(change.fields.map(field => field.replace(/^values\./, '')), [...Object.keys(form.state), 'reason', 'from']);
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, change.message ?? ''])));
    if (placed.strip) form.formError.value = change.message ?? '';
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
    :title="t('huvela.people.identity_persons.civil.form.title')"
    :form-id="form.id"
    :submit-label="t('huvela.people.identity_persons.form.save')"
    :loading="change.pending"
    :dirty="form.isDirty.value || kind === 'correction'"
  >
    <template #intro>
      {{ t('huvela.people.identity_persons.civil.form.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-6"
      @submit="onSubmit"
    >
      <ImansFormSection :title="t('huvela.people.identity_persons.civil.form.when')">
        <URadioGroup
          v-model="kind"
          :items="kindItems"
          :legend="t('huvela.people.identity_persons.civil.form.kind')"
        />
        <UFormField
          name="from"
          :label="kind === 'change' ? t('huvela.people.identity_persons.civil.form.from_change') : t('huvela.people.identity_persons.civil.form.from_correction')"
          required
        >
          <UInput
            v-model="from"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="reason"
          :label="t('huvela.people.identity_persons.civil.form.reason')"
          :required="kind === 'correction'"
          :hint="kind === 'change' ? t('huvela.people.identity_persons.form.optional') : undefined"
        >
          <UTextarea
            v-model="reason"
            class="w-full"
            :rows="2"
          />
        </UFormField>
      </ImansFormSection>
      <ImansFormSection :title="t('huvela.people.identity_persons.civil.form.names')">
        <UFormField
          name="legalName"
          :label="t('huvela.people.identity_persons.fields.legal_name')"
          :description="t('huvela.people.identity_persons.fields.legal_name_help')"
          required
        >
          <UInput
            v-model="form.state.legalName"
            class="w-full"
          />
        </UFormField>
        <div class="grid gap-4 @md:grid-cols-2">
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
        </div>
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
        <div
          v-if="form.state.socialName"
          class="grid gap-4 @md:grid-cols-2"
        >
          <UFormField
            name="socialGivenNames"
            :label="t('huvela.people.identity_persons.fields.social_given_names')"
            :hint="t('huvela.people.identity_persons.form.optional')"
          >
            <UInput
              v-model="form.state.socialGivenNames"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="socialFamilyNames"
            :label="t('huvela.people.identity_persons.fields.social_family_names')"
            :hint="t('huvela.people.identity_persons.form.optional')"
          >
            <UInput
              v-model="form.state.socialFamilyNames"
              class="w-full"
            />
          </UFormField>
        </div>
      </ImansFormSection>
      <ImansFormSection :title="t('huvela.people.identity_persons.civil.form.civil')">
        <div class="grid gap-4 @md:grid-cols-2">
          <UFormField
            name="sex"
            :label="t('huvela.people.identity_persons.fields.sex')"
            :description="t('huvela.people.identity_persons.fields.sex_help')"
          >
            <USelect
              v-model="form.state.sex"
              class="w-full"
              :items="sexItems"
            />
          </UFormField>
          <UFormField
            name="maritalStatus"
            :label="t('huvela.people.identity_persons.fields.marital_status')"
          >
            <USelect
              v-model="form.state.maritalStatus"
              class="w-full"
              :items="marital.options.value"
            />
          </UFormField>
          <UFormField
            name="educationLevel"
            :label="t('huvela.people.identity_persons.fields.education_level')"
          >
            <USelect
              v-model="form.state.educationLevel"
              class="w-full"
              :items="education.options.value"
            />
          </UFormField>
          <UFormField
            name="nationalities"
            :label="t('huvela.people.identity_persons.fields.nationalities')"
          >
            <USelectMenu
              v-model="form.state.nationalities"
              class="w-full"
              multiple
              value-key="value"
              :items="countries"
            />
          </UFormField>
        </div>
      </ImansFormSection>
      <ImansFormSection
        :title="t('huvela.people.identity_persons.civil.form.birth')"
        :description="correctionOnly ? t('huvela.people.identity_persons.civil.form.birth_correction_only') : undefined"
      >
        <div class="grid gap-4 @md:grid-cols-2">
          <UFormField
            name="birthDate"
            :label="t('huvela.people.identity_persons.fields.birth_date')"
          >
            <UInput
              v-model="form.state.birthDate"
              type="date"
              class="w-full"
              :disabled="correctionOnly"
            />
          </UFormField>
          <UFormField
            name="birthCountry"
            :label="t('huvela.people.identity_persons.fields.birth_country')"
          >
            <USelectMenu
              v-model="form.state.birthCountry"
              class="w-full"
              value-key="value"
              :items="countries"
              :disabled="correctionOnly"
            />
          </UFormField>
          <UFormField
            name="birthPlace"
            :label="t('huvela.people.identity_persons.fields.birth_place')"
          >
            <UInput
              v-model="form.state.birthPlace"
              class="w-full"
              :disabled="correctionOnly"
            />
          </UFormField>
          <UFormField
            name="parentOne"
            :label="t('huvela.people.identity_persons.fields.parent_one')"
          >
            <UInput
              v-model="form.state.parentOne"
              class="w-full"
              :disabled="correctionOnly"
            />
          </UFormField>
          <UFormField
            name="parentTwo"
            :label="t('huvela.people.identity_persons.fields.parent_two')"
          >
            <UInput
              v-model="form.state.parentTwo"
              class="w-full"
              :disabled="correctionOnly"
            />
          </UFormField>
        </div>
      </ImansFormSection>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
