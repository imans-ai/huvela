<script setup lang="ts">
/**
 * For me › My privacy (`/huvela/me/privacy`): what the Directory shows about me. What colleagues
 * always see is listed; each opt-in field (pronouns, birthday as day and month, personal phone,
 * about, languages, links) is a switch that saves at once, beside the value it would publish. What
 * is never shown is said too. Below, the sections other groups contribute
 * (`registerPrivacySection`: Voluntary Self-identification). Phone-first; a user linked to no
 * Person is told so by the error state.
 */
import { computed, ref } from 'vue';
import { PUBLICATION_FIELDS, groupOf, privacySections, useChangeMyPersonalData, useMyPersonalData } from '../../../areas/people';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.people.nav.my_privacy' }],
  permission: 'huvela.self.use',
});

type PublicationField = (typeof PUBLICATION_FIELDS)[number];

const { t, locale } = useI18n();
const toast = useToast();
const KEY = 'huvela.people.identity_personal_data';
const mine = useMyPersonalData();
const change = useChangeMyPersonalData();
const saving = ref<PublicationField | null>(null);
const sections = privacySections();
const ALWAYS = ['name', 'job', 'manager', 'work_contact'] as const;

/** A birthday as the Directory shows it: day and month, never the year. */
const dayAndMonth = (date: string) => new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** The value an opt-in field would publish, or `null` when there is nothing to publish yet. */
function valueOf(field: PublicationField): string | null {
  const data = mine.data;
  if (!data) return null;
  switch (field) {
    case 'pronouns':
      return data.profile?.pronouns ?? null;
    case 'birthday':
      return data.civil?.birthDate ? dayAndMonth(data.civil.birthDate) : null;
    case 'personalPhone':
      return data.contact?.personalPhone ?? null;
    case 'about':
      return data.profile?.about ?? null;
    case 'languages':
      return data.profile && data.profile.languages.length > 0 ? data.profile.languages.map(item => item.code).join(', ') : null;
    case 'links':
      return data.profile && data.profile.links.length > 0 ? data.profile.links.map(item => item.label).join(', ') : null;
    case 'photo':
      return data.profile?.hasPhoto ? t(`${KEY}.privacy.photo_on_file`) : null;
  }
}

const published = computed(() => mine.data?.profile?.publication);

async function publish(field: PublicationField, value: boolean) {
  const data = mine.data;
  const profile = data ? groupOf(data, 'profile') : undefined;
  if (!profile) return;
  saving.value = field;
  const result = await change.run({ group: 'profile', values: { publication: { [field]: value } }, expectedRevision: profile.revision });
  saving.value = null;
  if (!result) {
    toast.add({ title: change.message ?? '', color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t(result.outcome === 'applied' ? `${KEY}.privacy.saved` : `${KEY}.saved.requested`), color: 'success', icon: 'i-lucide-check' });
  await mine.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-privacy"
    width="medium"
  >
    <HuvelaRegion :query="mine">
      <template #default>
        <div class="flex flex-col gap-8">
          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t(`${KEY}.privacy.always_title`)"
              :description="t(`${KEY}.privacy.always_description`)"
            />
            <ul
              role="list"
              class="flex flex-col gap-2 text-default"
            >
              <li
                v-for="item in ALWAYS"
                :key="item"
                class="flex items-center gap-2"
              >
                <UIcon
                  name="i-lucide-eye"
                  class="size-4 shrink-0 text-dimmed"
                  aria-hidden="true"
                />
                {{ t(`${KEY}.privacy.always.${item}`) }}
              </li>
            </ul>
          </section>
          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t(`${KEY}.privacy.optional_title`)"
              :description="t(`${KEY}.privacy.optional_description`)"
            />
            <ul
              role="list"
              class="grid grid-cols-1 gap-3"
            >
              <li
                v-for="field in PUBLICATION_FIELDS"
                :key="field"
                class="flex min-h-16 flex-col gap-2 rounded-md border border-default bg-default p-4"
              >
                <USwitch
                  :model-value="published?.[field] === true"
                  :label="t(`${KEY}.privacy.fields.${field}`)"
                  :description="valueOf(field) ?? t(`${KEY}.privacy.nothing_yet`)"
                  :loading="saving === field"
                  :disabled="saving !== null"
                  @update:model-value="value => publish(field, value)"
                />
              </li>
            </ul>
            <p class="text-sm text-muted">
              {{ t(`${KEY}.privacy.edit_values`) }}
              <NuxtLink
                to="/huvela/me/record"
                class="font-medium text-primary hover:underline"
              >
                {{ t(`${KEY}.privacy.to_record`) }}
              </NuxtLink>
            </p>
          </section>
          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t(`${KEY}.privacy.never_title`)"
              :description="t(`${KEY}.privacy.never_description`)"
            />
          </section>
          <section
            v-for="section in sections"
            :key="section.id"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader :title="t(section.labelKey)" />
            <component :is="section.component" />
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
