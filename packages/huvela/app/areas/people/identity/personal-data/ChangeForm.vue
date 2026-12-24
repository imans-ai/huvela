<script setup lang="ts">
/**
 * Changes one field group of personal data in a slideover, for the person themself (`mode: self`)
 * or for HR (`mode: staff`). The intro says what happens on save: a direct change applies at once,
 * a request goes to HR with its evidence and a note, an HR edit applies at once with its reason
 * and the person is told. Dated groups ask from when and whether it is a change or a correction;
 * evidence is a photo or scan (on a phone, the camera). With `request`, the form edits a returned
 * request and submits it again. The form sends the group's revision: a concurrent change is a
 * conflict, not an overwrite.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { useCatalogOptions } from '../../../../kernel/catalog';
import { fileProblem, toBase64 } from '../../../../kernel/documents';
import { countryOptions, placeFailure } from '../persons';
import { type ChangeFields, type ChangeState, DATED_GROUPS, initialState, payloadOf } from './forms';
import { type UploadFile, useChangeMyPersonalData, useChangePersonalData, useResubmitChangeRequest } from './queries';
import {
  type ChangeKind, type ChangeRequest, EMERGENCY_RELATIONS, type FieldGroup, type FieldGroupView, IMMIGRATION_STATUSES, LANGUAGE_LEVELS, type PersonalData,
} from './types';

const props = defineProps<{
  group: FieldGroup;
  view: FieldGroupView;
  data: PersonalData;
  mode: 'self' | 'staff';
  personId?: string;
  /** A returned request to change and submit again. */
  request?: ChangeRequest | null;
}>();
const emit = defineEmits<{ saved: [outcome: 'applied' | 'requested'] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const KEY = 'huvela.people.identity_personal_data';
const today = () => new Date().toISOString().slice(0, 10);

const stateOf = (): ChangeState => {
  const state = initialState(props.group, props.data);
  const proposed = props.request?.proposed;
  if (proposed) {
    for (const [key, value] of Object.entries(proposed)) {
      if (key in state.fields && (typeof value === 'string' || value === null)) state.fields[key as keyof ChangeFields] = value ?? '';
    }
    if (Array.isArray(proposed.contacts)) state.contacts = proposed.contacts as ChangeState['contacts'];
    if (Array.isArray(proposed.nationalities)) state.nationalities = proposed.nationalities as string[];
  }
  return state;
};

const form = useImansForm(z.looseObject({}), stateOf());
const kind = ref<ChangeKind>('change');
const from = ref(today());
const note = ref('');
const files = ref<File[] | null>(null);
const fileError = ref<string | undefined>(undefined);

watch(open, (opened) => {
  if (!opened) return;
  form.reset(stateOf());
  kind.value = props.request?.kind ?? 'change';
  from.value = props.request?.effectiveDate ?? today();
  note.value = props.request?.note ?? '';
  files.value = null;
  fileError.value = undefined;
});

const state = computed(() => form.state as ChangeState);
const dated = computed(() => DATED_GROUPS.includes(props.group));
const asks = computed(() => props.mode === 'self' && props.view.policy === 'request');
const takesEvidence = computed(() => asks.value || (props.mode === 'staff' && (props.group === 'immigration' || props.group === 'address' || props.group === 'names')));
const intro = computed(() => {
  if (props.mode === 'staff') return t(`${KEY}.form.intro_staff`);
  return t(asks.value ? `${KEY}.form.intro_request` : `${KEY}.form.intro_direct`);
});
const submitLabel = computed(() => (asks.value ? t(`${KEY}.form.submit_request`) : t(`${KEY}.form.save`)));

const mine = useChangeMyPersonalData();
const staff = useChangePersonalData(() => props.personId ?? '');
const resubmit = useResubmitChangeRequest(() => props.request?.id ?? '');
const command = computed(() => (props.request ? resubmit : props.mode === 'self' ? mine : staff));

const marital = useCatalogOptions('people.marital_status');
const education = useCatalogOptions('people.education_level');
const countries = computed(() => countryOptions(locale.value));
const options = (values: readonly string[], prefix: string) => values.map(value => ({ value, label: t(`${KEY}.${prefix}.${value}`) }));
const relationItems = computed(() => options(EMERGENCY_RELATIONS, 'relations'));
const statusItems = computed(() => options(IMMIGRATION_STATUSES, 'immigration_statuses'));
const levelItems = computed(() => options(LANGUAGE_LEVELS, 'language_levels'));
const sexItems = computed(() => ['female', 'male', 'unspecified'].map(value => ({ value, label: t(`huvela.people.identity_persons.sex.${value}`) })));
const addressTypeItems = computed(() => options(['residential', 'correspondence'], 'address_types'));
const kindItems = computed(() => (['change', 'correction'] as const).map(value => ({ value, label: t(`${KEY}.kinds.${value}`), description: t(`${KEY}.kinds.${value}_help`) })));

function addContact() {
  state.value.contacts.push({ name: '', relation: 'other', phone: '' });
}
function addLanguage() {
  state.value.languages.push({ code: '', level: 'intermediate' });
}
function addLink() {
  state.value.links.push({ label: '', url: '' });
}

async function evidence(): Promise<UploadFile[] | null> {
  const chosen = files.value ?? [];
  for (const file of chosen) {
    const problem = fileProblem(file);
    if (problem) {
      fileError.value = t(`huvela.documents.upload.${problem}`);
      return null;
    }
  }
  const out: UploadFile[] = [];
  for (const file of chosen) out.push({ name: file.name, content: toBase64(new Uint8Array(await file.arrayBuffer())) });
  return out;
}

async function onSubmit() {
  fileError.value = undefined;
  const uploads = await evidence();
  if (uploads === null) return;
  const values = payloadOf(props.group, state.value);
  const common = { effectiveDate: dated.value ? from.value : null, evidence: uploads, note: note.value.trim() || null, expectedRevision: props.view.revision };
  let outcome: 'applied' | 'requested' | null = null;
  if (props.request) {
    outcome = (await resubmit.run({ ...common, values }, { expectedVersion: props.request.version })) ? 'requested' : null;
  }
  else {
    const change = props.mode === 'self' ? mine : staff;
    outcome = (await change.run({ group: props.group, values, kind: kind.value, ...common }))?.outcome ?? null;
  }
  if (!outcome) {
    const failed = command.value;
    const placed = placeFailure(failed.fields.map(field => field.replace(/^values\./, 'fields.')), ['fields', 'contacts', 'nationalities', 'languages', 'links', 'note', 'evidence', 'effectiveDate']);
    form.clearErrors();
    if (placed.fields.includes('evidence')) fileError.value = failed.message ?? '';
    form.formError.value = failed.message ?? '';
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', outcome);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.groups.${group}.title`)"
    :form-id="form.id"
    :submit-label="submitLabel"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ intro }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-6"
      @submit="onSubmit"
    >
      <UAlert
        v-if="request?.decisionComment"
        color="warning"
        variant="subtle"
        icon="i-lucide-message-square-warning"
        :title="t(`${KEY}.form.returned_with`)"
        :description="request.decisionComment"
      />
      <ImansFormSection :title="t(`${KEY}.form.values`)">
        <template v-if="group === 'personal_phone'">
          <UFormField
            name="fields.personalPhone"
            :label="t(`${KEY}.fields.personal_phone`)"
          >
            <UInput
              v-model="state.fields.personalPhone"
              type="tel"
              autocomplete="tel"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="fields.otherPhone"
            :label="t(`${KEY}.fields.other_phone`)"
            :hint="t(`${KEY}.form.optional`)"
          >
            <UInput
              v-model="state.fields.otherPhone"
              type="tel"
              class="w-full"
            />
          </UFormField>
        </template>
        <UFormField
          v-else-if="group === 'personal_email'"
          name="fields.personalEmail"
          :label="t(`${KEY}.fields.personal_email`)"
        >
          <UInput
            v-model="state.fields.personalEmail"
            type="email"
            autocomplete="email"
            class="w-full"
          />
        </UFormField>
        <template v-else-if="group === 'address'">
          <UFormField
            name="fields.type"
            :label="t(`${KEY}.fields.address_type`)"
          >
            <USelect
              v-model="state.fields.type"
              :items="addressTypeItems"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="fields.line1"
            :label="t(`${KEY}.fields.line1`)"
            required
          >
            <UInput
              v-model="state.fields.line1"
              autocomplete="address-line1"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="fields.line2"
            :label="t(`${KEY}.fields.line2`)"
            :hint="t(`${KEY}.form.optional`)"
          >
            <UInput
              v-model="state.fields.line2"
              autocomplete="address-line2"
              class="w-full"
            />
          </UFormField>
          <div class="grid gap-4 @md:grid-cols-2">
            <UFormField
              name="fields.district"
              :label="t(`${KEY}.fields.district`)"
              :hint="t(`${KEY}.form.optional`)"
            >
              <UInput
                v-model="state.fields.district"
                class="w-full"
              />
            </UFormField>
            <UFormField
              name="fields.city"
              :label="t(`${KEY}.fields.city`)"
              required
            >
              <UInput
                v-model="state.fields.city"
                autocomplete="address-level2"
                class="w-full"
              />
            </UFormField>
            <UFormField
              name="fields.region"
              :label="t(`${KEY}.fields.region`)"
              :hint="t(`${KEY}.form.optional`)"
            >
              <UInput
                v-model="state.fields.region"
                autocomplete="address-level1"
                class="w-full"
              />
            </UFormField>
            <UFormField
              name="fields.postalCode"
              :label="t(`${KEY}.fields.postal_code`)"
              :hint="t(`${KEY}.form.optional`)"
            >
              <UInput
                v-model="state.fields.postalCode"
                autocomplete="postal-code"
                class="w-full"
              />
            </UFormField>
          </div>
          <UFormField
            name="fields.country"
            :label="t(`${KEY}.fields.country`)"
            required
          >
            <USelectMenu
              v-model="state.fields.country"
              :items="countries"
              value-key="value"
              class="w-full"
            />
          </UFormField>
        </template>
        <template v-else-if="group === 'immigration'">
          <UFormField
            name="fields.status"
            :label="t(`${KEY}.fields.immigration_status`)"
            required
          >
            <USelect
              v-model="state.fields.status"
              :items="statusItems"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="fields.country"
            :label="t(`${KEY}.fields.permit_country`)"
            required
          >
            <USelectMenu
              v-model="state.fields.country"
              :items="countries"
              value-key="value"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="fields.permitNumber"
            :label="t(`${KEY}.fields.permit_number`)"
            :hint="t(`${KEY}.form.optional`)"
          >
            <UInput
              v-model="state.fields.permitNumber"
              class="w-full"
            />
          </UFormField>
          <div class="grid gap-4 @md:grid-cols-2">
            <UFormField
              name="fields.validFrom"
              :label="t(`${KEY}.fields.valid_from`)"
              required
            >
              <UInput
                v-model="state.fields.validFrom"
                type="date"
                class="w-full"
              />
            </UFormField>
            <UFormField
              name="fields.validTo"
              :label="t(`${KEY}.fields.valid_to`)"
              :hint="t(`${KEY}.form.optional`)"
            >
              <UInput
                v-model="state.fields.validTo"
                type="date"
                class="w-full"
              />
            </UFormField>
          </div>
        </template>
        <template v-else-if="group === 'names'">
          <UFormField
            name="fields.socialName"
            :label="t(`${KEY}.fields.social_name`)"
            :description="t(`${KEY}.fields.social_name_help`)"
            :hint="t(`${KEY}.form.optional`)"
          >
            <UInput
              v-model="state.fields.socialName"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="fields.legalName"
            :label="t(`${KEY}.fields.legal_name`)"
            :description="t(`${KEY}.fields.legal_name_help`)"
            required
          >
            <UInput
              v-model="state.fields.legalName"
              class="w-full"
            />
          </UFormField>
        </template>
        <UFormField
          v-else-if="group === 'marital_status'"
          name="fields.maritalStatus"
          :label="t(`${KEY}.groups.marital_status.title`)"
        >
          <USelect
            v-model="state.fields.maritalStatus"
            :items="marital.options.value"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-else-if="group === 'education'"
          name="fields.educationLevel"
          :label="t(`${KEY}.groups.education.title`)"
        >
          <USelect
            v-model="state.fields.educationLevel"
            :items="education.options.value"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-else-if="group === 'nationality'"
          name="nationalities"
          :label="t(`${KEY}.groups.nationality.title`)"
        >
          <USelectMenu
            v-model="state.nationalities"
            :items="countries"
            value-key="value"
            multiple
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-else-if="group === 'sex'"
          name="fields.sex"
          :label="t(`${KEY}.groups.sex.title`)"
          :description="t(`${KEY}.fields.sex_help`)"
        >
          <USelect
            v-model="state.fields.sex"
            :items="sexItems"
            class="w-full"
          />
        </UFormField>
        <template v-else-if="group === 'birth'">
          <UFormField
            name="fields.birthDate"
            :label="t(`${KEY}.fields.birth_date`)"
          >
            <UInput
              v-model="state.fields.birthDate"
              type="date"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="fields.birthPlace"
            :label="t(`${KEY}.fields.birth_place`)"
          >
            <UInput
              v-model="state.fields.birthPlace"
              class="w-full"
            />
          </UFormField>
        </template>
        <UFormField
          v-else-if="group === 'preferred_name'"
          name="fields.preferredName"
          :label="t(`${KEY}.groups.preferred_name.title`)"
          :description="t(`${KEY}.fields.preferred_name_help`)"
        >
          <UInput
            v-model="state.fields.preferredName"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-else-if="group === 'pronouns'"
          name="fields.pronouns"
          :label="t(`${KEY}.groups.pronouns.title`)"
          :description="t(`${KEY}.fields.pronouns_help`)"
        >
          <UInput
            v-model="state.fields.pronouns"
            class="w-full"
          />
        </UFormField>
        <template v-else-if="group === 'profile'">
          <UFormField
            name="fields.about"
            :label="t(`${KEY}.fields.about`)"
            :hint="t(`${KEY}.form.optional`)"
          >
            <UTextarea
              v-model="state.fields.about"
              :rows="4"
              class="w-full"
            />
          </UFormField>
          <fieldset class="flex flex-col gap-3">
            <legend class="text-sm font-medium text-highlighted">
              {{ t(`${KEY}.fields.languages`) }}
            </legend>
            <div
              v-for="(language, index) in state.languages"
              :key="`language-${index}`"
              class="grid grid-cols-1 gap-2 @md:grid-cols-[1fr_1fr_auto]"
            >
              <UInput
                v-model="language.code"
                :aria-label="t(`${KEY}.fields.language_code`)"
                :placeholder="t(`${KEY}.fields.language_code`)"
              />
              <USelect
                v-model="language.level"
                :items="levelItems"
                :aria-label="t(`${KEY}.fields.language_level`)"
              />
              <ImansIconButton
                icon="i-lucide-trash-2"
                :label="t(`${KEY}.form.remove`)"
                @click="state.languages.splice(index, 1)"
              />
            </div>
            <UButton
              :label="t(`${KEY}.form.add_language`)"
              icon="i-lucide-plus"
              color="neutral"
              variant="outline"
              class="self-start"
              @click="addLanguage"
            />
          </fieldset>
          <fieldset class="flex flex-col gap-3">
            <legend class="text-sm font-medium text-highlighted">
              {{ t(`${KEY}.fields.links`) }}
            </legend>
            <div
              v-for="(link, index) in state.links"
              :key="`link-${index}`"
              class="grid grid-cols-1 gap-2 @md:grid-cols-[1fr_2fr_auto]"
            >
              <UInput
                v-model="link.label"
                :aria-label="t(`${KEY}.fields.link_label`)"
                :placeholder="t(`${KEY}.fields.link_label`)"
              />
              <UInput
                v-model="link.url"
                type="url"
                :aria-label="t(`${KEY}.fields.link_url`)"
                :placeholder="t(`${KEY}.fields.link_url`)"
              />
              <ImansIconButton
                icon="i-lucide-trash-2"
                :label="t(`${KEY}.form.remove`)"
                @click="state.links.splice(index, 1)"
              />
            </div>
            <UButton
              :label="t(`${KEY}.form.add_link`)"
              icon="i-lucide-plus"
              color="neutral"
              variant="outline"
              class="self-start"
              @click="addLink"
            />
          </fieldset>
        </template>
        <template v-else-if="group === 'emergency_contacts'">
          <div
            v-for="(contact, index) in state.contacts"
            :key="`contact-${index}`"
            class="flex flex-col gap-3 rounded-md border border-default p-4"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-medium text-highlighted">{{ t(`${KEY}.fields.contact_number`, { number: index + 1 }) }}</span>
              <ImansIconButton
                icon="i-lucide-trash-2"
                :label="t(`${KEY}.form.remove`)"
                @click="state.contacts.splice(index, 1)"
              />
            </div>
            <UFormField
              :name="`contacts.${index}.name`"
              :label="t(`${KEY}.fields.contact_name`)"
              required
            >
              <UInput
                v-model="contact.name"
                class="w-full"
              />
            </UFormField>
            <UFormField
              :name="`contacts.${index}.relation`"
              :label="t(`${KEY}.fields.contact_relation`)"
            >
              <USelect
                v-model="contact.relation"
                :items="relationItems"
                class="w-full"
              />
            </UFormField>
            <UFormField
              :name="`contacts.${index}.phone`"
              :label="t(`${KEY}.fields.contact_phone`)"
              required
            >
              <UInput
                v-model="contact.phone"
                type="tel"
                class="w-full"
              />
            </UFormField>
          </div>
          <UButton
            v-if="state.contacts.length < 5"
            :label="t(`${KEY}.form.add_contact`)"
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            class="self-start"
            @click="addContact"
          />
        </template>
      </ImansFormSection>
      <ImansFormSection
        v-if="dated && !request"
        :title="t(`${KEY}.form.when`)"
      >
        <URadioGroup
          v-model="kind"
          :items="kindItems"
          :legend="t(`${KEY}.form.kind`)"
        />
        <UFormField
          name="effectiveDate"
          :label="kind === 'change' ? t(`${KEY}.form.from_change`) : t(`${KEY}.form.from_correction`)"
          required
        >
          <UInput
            v-model="from"
            type="date"
            class="w-full"
          />
        </UFormField>
      </ImansFormSection>
      <ImansFormSection
        v-if="takesEvidence || mode === 'staff' || asks"
        :title="t(`${KEY}.form.support`)"
      >
        <UFormField
          v-if="takesEvidence"
          name="evidence"
          :label="t(`${KEY}.form.evidence`)"
          :description="t(view.evidenceRequired && asks ? `${KEY}.form.evidence_required` : `${KEY}.form.evidence_help`)"
          :error="fileError"
          :required="view.evidenceRequired && asks"
        >
          <UFileUpload
            v-model="files"
            multiple
            accept="image/*,.pdf,application/pdf"
            layout="list"
            class="w-full"
            :label="t(`${KEY}.form.evidence_drop`)"
            :description="t(`${KEY}.form.evidence_drop_help`)"
          />
        </UFormField>
        <UFormField
          name="note"
          :label="mode === 'staff' ? t(`${KEY}.form.reason`) : t(`${KEY}.form.note`)"
          :required="mode === 'staff'"
          :hint="mode === 'staff' ? undefined : t(`${KEY}.form.optional`)"
        >
          <UTextarea
            v-model="note"
            :rows="2"
            class="w-full"
          />
        </UFormField>
      </ImansFormSection>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
