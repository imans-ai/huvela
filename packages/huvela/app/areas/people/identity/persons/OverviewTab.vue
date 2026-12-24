<script setup lang="ts">
/**
 * The Overview tab of the Person Record, a summary and a way into the details: the names the Person
 * goes by, the Person Code, when the record was created, the identification documents the viewer may
 * read (with a link to the Personal data tab, shown only when the viewer may open it), the
 * Organization's Custom Fields about the Person and, for a specialist who manages people, the
 * possible duplicates to review (and the merge review, for a holder of `huvela.people.merge`).
 * Every later tab follows this layout: sections with an `ImansSectionHeader` and a description
 * list of fields. The employment summary is not here: the
 * relationships groups contribute their own tab to the frame (`registerRecordTab`). There is no
 * contact data in this group, so there is no contact summary.
 *
 * Props of every Record tab: `record` (the frame's query result). Event: `changed` when the tab
 * changed something the header shows.
 */
import { computed } from 'vue';
import { CustomFieldsPanel } from '../../../../kernel/custom-fields';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { useCivilIdentity, useDuplicateCandidates, useIdentifiers } from './queries';
import { type Identifier, PERSONAL_TAB, type PersonRecord, isKnown } from './types';

const props = defineProps<{ record: PersonRecord }>();
defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const route = useRoute();
const person = computed(() => props.record.person);
const personId = computed(() => props.record.person.id);
/** The personal-data summary is only asked for a viewer who may open the Personal data tab. */
const mayReadPersonal = computed(() => props.record.tabs.includes(PERSONAL_TAB));
const civil = mayReadPersonal.value ? useCivilIdentity(personId, null) : null;
const identifiers = mayReadPersonal.value ? useIdentifiers(personId) : null;
const personalLink = computed(() => ({ query: { ...route.query, tab: PERSONAL_TAB } }));
const socialName = computed(() => {
  const current = civil?.data?.current;
  return current && isKnown(current) && current.socialName && current.socialName !== person.value.displayName ? current.socialName : null;
});
/** The documents in force, the first few: the whole list is in the Personal data tab. */
const keyIdentifiers = computed<readonly Identifier[]>(() => (identifiers?.data?.items ?? [])
  .filter(item => item.validity !== 'ended' && item.replacedById === null)
  .slice(0, 4));
const identifierText = (item: Identifier) => item.formatted ?? item.value ?? t('huvela.people.identity_persons.overview.not_recorded');
const mayManage = computed(() => session.can('huvela.people.manage'));
const duplicates = mayManage.value ? useDuplicateCandidates(() => props.record.person.id) : null;
/** A holder of the merge Permission reviews a candidate pair on the merge page. */
const mayMerge = computed(() => session.can('huvela.people.merge'));

const facts = computed(() => [
  { key: 'everyday', label: t('huvela.people.identity_persons.overview.everyday_name'), value: person.value.displayName },
  { key: 'formal', label: t('huvela.people.identity_persons.overview.formal_name'), value: person.value.formalName ?? t('huvela.people.identity_persons.overview.not_recorded') },
  ...(socialName.value ? [{ key: 'social', label: t('huvela.people.identity_persons.fields.social_name'), value: socialName.value }] : []),
  { key: 'code', label: t('huvela.people.identity_persons.overview.person_code'), value: person.value.personCode ?? t('huvela.people.identity_persons.overview.no_code') },
  { key: 'created', label: t('huvela.people.identity_persons.overview.created'), value: format.instant(person.value.createdAt) },
]);

const reasonsOf = (reasons: readonly string[]) => reasons.map(reason => t(`huvela.people.identity_persons.duplicates.reasons.${reason}`)).join(' · ');

const noDuplicates = computed(() => ({
  icon: 'i-lucide-copy-check',
  title: t('huvela.people.identity_persons.duplicates.empty.title'),
  description: t('huvela.people.identity_persons.duplicates.empty.description'),
}));
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex flex-col gap-3">
      <ImansSectionHeader
        :title="t('huvela.people.identity_persons.overview.title')"
        :description="t('huvela.people.identity_persons.overview.description')"
      />
      <dl class="grid gap-x-6 @3xl:grid-cols-2">
        <div
          v-for="fact in facts"
          :key="fact.key"
          class="flex flex-col gap-1 border-b border-default py-3"
        >
          <dt class="text-sm text-muted">
            {{ fact.label }}
          </dt>
          <dd class="text-highlighted">
            {{ fact.value }}
          </dd>
        </div>
      </dl>
    </section>
    <section
      v-if="mayReadPersonal"
      class="flex flex-col gap-3"
    >
      <ImansSectionHeader
        :title="t('huvela.people.identity_persons.identifiers.title')"
        :description="t('huvela.people.identity_persons.overview.identifiers_description')"
      >
        <template #actions>
          <UButton
            :label="t('huvela.people.identity_persons.overview.open_personal')"
            :to="personalLink"
            icon="i-lucide-arrow-right"
            trailing
            color="neutral"
            variant="outline"
          />
        </template>
      </ImansSectionHeader>
      <p
        v-if="keyIdentifiers.length === 0"
        class="text-sm text-muted"
      >
        {{ t('huvela.people.identity_persons.overview.no_identifiers') }}
      </p>
      <ul
        v-else
        class="flex flex-col"
      >
        <li
          v-for="item in keyIdentifiers"
          :key="item.id"
          class="flex flex-wrap items-center justify-between gap-2 border-b border-default py-3 last:border-b-0"
        >
          <div class="flex min-w-0 flex-col">
            <span class="text-sm text-muted">{{ t(item.schemeLabelKey) }}</span>
            <span class="text-highlighted tabular-nums">{{ identifierText(item) }}</span>
          </div>
          <UBadge
            :label="item.verifiedAt ? t('huvela.people.identity_persons.identifiers.verified') : t('huvela.people.identity_persons.identifiers.unverified')"
            :color="item.verifiedAt ? 'success' : 'neutral'"
            variant="subtle"
          />
        </li>
      </ul>
    </section>
    <section class="flex flex-col gap-3">
      <ImansSectionHeader
        :title="t('huvela.people.identity_persons.overview.custom_fields')"
        :description="t('huvela.people.identity_persons.overview.custom_fields_description')"
      />
      <CustomFieldsPanel
        entity="people.person"
        :record-id="person.id"
      />
    </section>
    <section
      v-if="duplicates"
      class="flex flex-col gap-3"
    >
      <ImansSectionHeader
        :title="t('huvela.people.identity_persons.duplicates.title')"
        :description="t('huvela.people.identity_persons.duplicates.description')"
      />
      <HuvelaRegion
        :query="duplicates"
        :empty="noDuplicates"
      >
        <template #default="{ data }">
          <ul class="flex flex-col">
            <li
              v-for="candidate in data"
              :key="candidate.personId"
              class="flex flex-wrap items-center justify-between gap-2 border-b border-default py-3 last:border-b-0"
            >
              <div class="flex min-w-0 flex-col gap-1">
                <ULink
                  :to="`/huvela/people/${candidate.personId}`"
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
              <div class="flex flex-wrap items-center gap-2">
                <UBadge
                  :label="t('huvela.people.identity_persons.duplicates.score', { score: Math.round(candidate.score * 100) })"
                  color="warning"
                  variant="subtle"
                />
                <UButton
                  v-if="mayMerge"
                  :label="t('huvela.people.identity_lifecycle.merge.review')"
                  :to="{ path: '/huvela/people/merge', query: { survivor: person.id, absorbed: candidate.personId } }"
                  icon="i-lucide-merge"
                  color="neutral"
                  variant="outline"
                />
              </div>
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </section>
  </div>
</template>
