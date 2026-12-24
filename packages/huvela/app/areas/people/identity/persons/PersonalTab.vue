<script setup lang="ts">
/**
 * The Personal tab of the Person Record: the civil identity as of a date, with its history (Changes,
 * Corrections and what they replaced), and the identifiers with their validity and verification.
 * Shown only to a viewer who reads `personal_identity`; a specialist who manages people changes the
 * civil identity and adds, verifies, corrects or ends identifiers here.
 *
 * Props and events as every Record tab (`OverviewTab.vue`).
 */
import { computed, ref } from 'vue';
import { useCatalogOptions } from '../../../../kernel/catalog';
import { HuvelaRecordsOnlyNotice } from '../../../../kernel/country';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import CivilIdentityForm from './CivilIdentityForm.vue';
import IdentifierForm from './IdentifierForm.vue';
import { useCivilIdentity, useIdentifiers, useVerifyIdentifier } from './queries';
import { type CivilIdentityEntry, type Identifier, type PersonRecord, countryName, isKnown } from './types';

const props = defineProps<{ record: PersonRecord }>();
const emit = defineEmits<{ changed: [] }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const personId = computed(() => props.record.person.id);
const mayManage = computed(() => session.can('huvela.people.manage') && !props.record.self);
const today = new Date().toISOString().slice(0, 10);
const asOf = ref(today);

const civil = useCivilIdentity(personId, asOf);
const identifiers = useIdentifiers(personId);
const marital = useCatalogOptions('people.marital_status');
const education = useCatalogOptions('people.education_level');

const current = computed<CivilIdentityEntry | null>(() => (civil.data && isKnown(civil.data.current) ? civil.data.current : null));
const unknownFrom = computed(() => (civil.data && !isKnown(civil.data.current) ? civil.data.current.knownFrom : null));

const optionLabel = (options: readonly { value: string; label: string }[], code: string | null | undefined) =>
  (code ? options.find(option => option.value === code)?.label ?? code : null);
const countries = (codes: readonly string[] | undefined) => (codes ?? []).map(code => countryName(code, locale.value)).join(', ');

const fields = computed(() => {
  const entry = current.value;
  if (!entry) return [];
  const notRecorded = t('huvela.people.identity_persons.overview.not_recorded');
  const rows: { key: string; label: string; value: string }[] = [
    { key: 'legalName', label: t('huvela.people.identity_persons.fields.legal_name'), value: entry.legalName ?? notRecorded },
    { key: 'socialName', label: t('huvela.people.identity_persons.fields.social_name'), value: entry.socialName ?? notRecorded },
    { key: 'sex', label: t('huvela.people.identity_persons.fields.sex'), value: entry.sex ? t(`huvela.people.identity_persons.sex.${entry.sex}`) : notRecorded },
    { key: 'maritalStatus', label: t('huvela.people.identity_persons.fields.marital_status'), value: optionLabel(marital.options.value, entry.maritalStatus) ?? notRecorded },
    { key: 'educationLevel', label: t('huvela.people.identity_persons.fields.education_level'), value: optionLabel(education.options.value, entry.educationLevel) ?? notRecorded },
    { key: 'nationalities', label: t('huvela.people.identity_persons.fields.nationalities'), value: countries(entry.nationalities) || notRecorded },
    { key: 'birthDate', label: t('huvela.people.identity_persons.fields.birth_date'), value: entry.birthDate ? format.date(entry.birthDate) : notRecorded },
    { key: 'birthPlace', label: t('huvela.people.identity_persons.fields.birth_place'), value: [entry.birthPlace, entry.birthCountry ? countryName(entry.birthCountry, locale.value) : null].filter(Boolean).join(', ') || notRecorded },
    { key: 'parentNames', label: t('huvela.people.identity_persons.fields.parent_names'), value: (entry.parentNames ?? []).join(' · ') || notRecorded },
  ];
  return rows;
});

const period = (entry: { from: string; to: string | null }) => (entry.to
  ? t('huvela.people.identity_persons.civil.period', { from: format.date(entry.from), to: format.date(entry.to) })
  : t('huvela.people.identity_persons.civil.since', { from: format.date(entry.from) }));

const civilOpen = ref(false);
const identifierOpen = ref(false);
const identifierMode = ref<'add' | 'correct' | 'end'>('add');
const selected = ref<Identifier | null>(null);
const verifying = ref<string>('');
const verify = useVerifyIdentifier(verifying);

function openIdentifier(mode: 'add' | 'correct' | 'end', identifier: Identifier | null = null) {
  identifierMode.value = mode;
  selected.value = identifier;
  identifierOpen.value = true;
}

async function verifyOne(identifier: Identifier) {
  verifying.value = identifier.id;
  if (await verify.run({}, { expectedVersion: identifier.version })) await identifiers.refresh();
}

async function civilSaved() {
  await civil.refresh();
  emit('changed');
}

const schemeLabel = (identifier: Identifier) => t(identifier.schemeLabelKey);
const VALIDITY_COLORS = { valid: 'success', not_yet: 'info', ended: 'neutral' } as const;

const noIdentifiers = computed(() => ({
  icon: 'i-lucide-fingerprint',
  title: t('huvela.people.identity_persons.identifiers.empty.title'),
  description: mayManage.value ? t('huvela.people.identity_persons.identifiers.empty.description') : t('huvela.people.identity_persons.identifiers.empty.description_view'),
}));
</script>

<template>
  <div class="flex flex-col gap-8">
    <HuvelaRecordsOnlyNotice
      v-if="record.person.recordsOnly"
      level="partial"
      :notes="['huvela.pack.generic.people.notes.records_only']"
    />
    <section class="flex flex-col gap-3">
      <ImansSectionHeader
        :title="t('huvela.people.identity_persons.civil.title')"
        :description="t('huvela.people.identity_persons.civil.description')"
      >
        <template #actions>
          <UFormField
            :label="t('huvela.people.identity_persons.civil.as_of')"
            class="flex items-center gap-2"
          >
            <UInput
              v-model="asOf"
              type="date"
            />
          </UFormField>
          <UButton
            v-if="mayManage"
            :label="t('huvela.people.identity_persons.civil.edit')"
            icon="i-lucide-pencil"
            color="neutral"
            variant="outline"
            @click="civilOpen = true"
          />
        </template>
      </ImansSectionHeader>
      <HuvelaRegion :query="civil">
        <template #default="{ data }">
          <p
            v-if="!current"
            class="text-muted"
          >
            {{ unknownFrom ? t('huvela.people.identity_persons.civil.unknown_until', { date: format.date(unknownFrom) }) : t('huvela.people.identity_persons.civil.unknown') }}
          </p>
          <dl
            v-else
            class="grid gap-x-6 @3xl:grid-cols-2"
          >
            <div
              v-for="field in fields"
              :key="field.key"
              class="flex flex-col gap-1 border-b border-default py-3"
            >
              <dt class="text-sm text-muted">
                {{ field.label }}
              </dt>
              <dd class="text-highlighted">
                {{ field.value }}
              </dd>
            </div>
          </dl>
          <details
            v-if="data.history.length > 1 || data.superseded.length > 0"
            class="mt-4"
          >
            <summary class="cursor-pointer text-sm font-medium text-highlighted">
              {{ t('huvela.people.identity_persons.civil.history', { count: data.history.length + data.superseded.length }) }}
            </summary>
            <ol class="mt-2 flex flex-col">
              <li
                v-for="entry in [...data.history].reverse()"
                :key="entry.rowId"
                class="flex flex-col gap-1 border-b border-default py-2 last:border-b-0"
              >
                <span class="text-highlighted">{{ entry.formalName ?? entry.legalName }}</span>
                <span class="text-sm text-muted">
                  {{ period(entry) }} · {{ t(`huvela.people.identity_persons.civil.kinds.${entry.kind}`) }}<template v-if="entry.reason"> · {{ entry.reason }}</template>
                </span>
              </li>
              <li
                v-for="entry in data.superseded"
                :key="entry.rowId"
                class="flex flex-col gap-1 border-b border-default py-2 text-muted last:border-b-0"
              >
                <span class="line-through">{{ entry.formalName ?? entry.legalName }}</span>
                <span class="text-sm">
                  {{ period(entry) }} · {{ t('huvela.people.identity_persons.civil.replaced', { date: format.instant(entry.supersededAt!) }) }}
                </span>
              </li>
            </ol>
          </details>
        </template>
      </HuvelaRegion>
    </section>
    <section class="flex flex-col gap-3">
      <ImansSectionHeader
        :title="t('huvela.people.identity_persons.identifiers.title')"
        :description="t('huvela.people.identity_persons.identifiers.description')"
      >
        <template #actions>
          <UButton
            v-if="mayManage"
            :label="t('huvela.people.identity_persons.identifiers.add')"
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            @click="openIdentifier('add')"
          />
        </template>
      </ImansSectionHeader>
      <HuvelaRegion
        :query="identifiers"
        :empty="noIdentifiers"
      >
        <template #default="{ data }">
          <ul class="flex flex-col">
            <li
              v-for="identifier in data.items"
              :key="identifier.id"
              class="flex flex-wrap items-center justify-between gap-3 border-b border-default py-3 last:border-b-0"
            >
              <div class="flex min-w-0 flex-col gap-1">
                <span class="text-sm text-muted">
                  {{ schemeLabel(identifier) }} · {{ countryName(identifier.issuingCountry, locale) }}
                </span>
                <span class="font-medium text-highlighted tabular-nums">
                  {{ identifier.formatted ?? t('huvela.people.identity_persons.identifiers.hidden') }}
                </span>
                <div class="flex flex-wrap gap-2">
                  <UBadge
                    :label="t(`huvela.people.identity_persons.identifiers.validity.${identifier.validity}`)"
                    :color="VALIDITY_COLORS[identifier.validity]"
                    variant="subtle"
                  />
                  <UBadge
                    :label="identifier.verifiedAt ? t('huvela.people.identity_persons.identifiers.verified') : t('huvela.people.identity_persons.identifiers.unverified')"
                    :color="identifier.verifiedAt ? 'success' : 'warning'"
                    variant="outline"
                  />
                  <UBadge
                    v-if="identifier.unique"
                    :label="t('huvela.people.identity_persons.identifiers.unique')"
                    color="neutral"
                    variant="outline"
                  />
                </div>
              </div>
              <div
                v-if="mayManage && identifier.value"
                class="flex flex-wrap gap-2"
              >
                <UButton
                  v-if="!identifier.verifiedAt"
                  :label="t('huvela.people.identity_persons.identifiers.verify')"
                  :aria-label="t('huvela.people.identity_persons.identifiers.verify_named', { scheme: schemeLabel(identifier) })"
                  color="neutral"
                  variant="outline"
                  :loading="verify.pending && verifying === identifier.id"
                  @click="verifyOne(identifier)"
                />
                <UButton
                  :label="t('huvela.people.identity_persons.identifiers.correct')"
                  :aria-label="t('huvela.people.identity_persons.identifiers.correct_named', { scheme: schemeLabel(identifier) })"
                  color="neutral"
                  variant="outline"
                  @click="openIdentifier('correct', identifier)"
                />
                <UButton
                  v-if="identifier.validity !== 'ended'"
                  :label="t('huvela.people.identity_persons.identifiers.end')"
                  :aria-label="t('huvela.people.identity_persons.identifiers.end_named', { scheme: schemeLabel(identifier) })"
                  color="neutral"
                  variant="outline"
                  @click="openIdentifier('end', identifier)"
                />
              </div>
            </li>
          </ul>
          <p
            v-if="verify.message"
            class="text-sm text-error"
            role="alert"
          >
            {{ verify.message }}
          </p>
        </template>
      </HuvelaRegion>
    </section>
    <CivilIdentityForm
      v-model:open="civilOpen"
      :person-id="personId"
      :entry="current"
      :version="civil.data?.version ?? record.person.version"
      :today="today"
      @saved="civilSaved"
    />
    <IdentifierForm
      v-model:open="identifierOpen"
      :person-id="personId"
      :mode="identifierMode"
      :identifier="selected"
      :today="today"
      @saved="identifiers.refresh()"
    />
  </div>
</template>
