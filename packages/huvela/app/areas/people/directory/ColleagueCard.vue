<script setup lang="ts">
import { PersonAvatar } from '../../../kernel/people-port';
/**
 * A colleague's public profile: the default card (everyday name, photo or initials, and per
 * relationship the Job title, unit, manager, work e-mail and phone, work city, and a badge for a
 * kind other than employee) and the opt-in fields the person chose to publish. Each relationship
 * links to the org chart centred on its unit; the manager links to their card, or is shown as a
 * restricted profile.
 */
import { computed } from 'vue';
import { type CardRelationship, type DirectoryCard, birthdayText } from './types';

const props = defineProps<{ card: DirectoryCard }>();

const { t, locale } = useI18n();
const published = computed(() => props.card.published);
const languageName = (code: string) => {
  try {
    return new Intl.DisplayNames([locale.value], { type: 'language' }).of(code) ?? code;
  }
  catch {
    return code;
  }
};
const birthday = computed(() => (published.value.birthday ? birthdayText(published.value.birthday, locale.value) : null));
const hasPublished = computed(() => !!(published.value.about || birthday.value || published.value.personalPhone || published.value.languages?.length || published.value.links?.length));
const chartLink = (relationship: CardRelationship) => (relationship.unitId
  ? { path: '/huvela/directory/org-chart', query: { unit: relationship.unitId } }
  : { path: '/huvela/directory/org-chart', query: { person: props.card.personId } });
const telOf = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex items-center gap-4">
      <PersonAvatar
        :name="card.name"
        :photo-url="published.photoUrl ?? null"
        size="3xl"
        aria-hidden="true"
      />
      <div class="flex min-w-0 flex-col gap-1">
        <h2 class="font-heading text-xl font-semibold text-highlighted">
          {{ card.name }}
        </h2>
        <p
          v-if="published.pronouns"
          class="text-sm text-muted"
        >
          {{ published.pronouns }}
        </p>
      </div>
    </header>

    <section
      v-for="relationship in card.relationships"
      :key="relationship.relationshipId"
      class="flex flex-col gap-3 rounded-md border border-default p-4"
      :aria-label="relationship.legalEntityName"
    >
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="font-heading text-base font-medium text-highlighted">
          {{ relationship.jobTitle ?? t('huvela.people.directory.card.no_job') }}
        </h3>
        <UBadge
          v-if="relationship.badge"
          :label="t(`huvela.people.directory.kinds.${relationship.badge}`)"
          color="neutral"
          variant="subtle"
        />
        <UBadge
          v-if="relationship.externalPartyName"
          :label="relationship.externalPartyName"
          color="neutral"
          variant="outline"
        />
      </div>
      <dl class="grid grid-cols-1 gap-x-6 gap-y-3 @3xl:grid-cols-2">
        <div class="flex flex-col gap-0.5">
          <dt class="text-sm text-muted">
            {{ t('huvela.people.directory.card.legal_entity') }}
          </dt>
          <dd class="text-default">
            {{ relationship.legalEntityName }}
          </dd>
        </div>
        <div
          v-if="relationship.unitName"
          class="flex flex-col gap-0.5"
        >
          <dt class="text-sm text-muted">
            {{ t('huvela.people.directory.card.unit') }}
          </dt>
          <dd class="text-default">
            {{ relationship.unitName }}
          </dd>
        </div>
        <div class="flex flex-col gap-0.5">
          <dt class="text-sm text-muted">
            {{ t('huvela.people.directory.card.manager') }}
          </dt>
          <dd class="text-default">
            <NuxtLink
              v-if="relationship.manager?.kind === 'person'"
              :to="`/huvela/directory/${relationship.manager.personId}`"
              class="inline-flex items-center gap-2 rounded-md text-highlighted hover:underline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <PersonAvatar
                :person-id="relationship.manager.personId"
                :name="relationship.manager.name"
                size="xs"
                aria-hidden="true"
              />
              {{ relationship.manager.name }}
            </NuxtLink>
            <span
              v-else-if="relationship.manager?.kind === 'restricted'"
              class="text-muted"
            >{{ t('huvela.people.directory.restricted.name') }}</span>
            <span
              v-else
              class="text-muted"
            >{{ t('huvela.people.directory.card.no_manager') }}</span>
          </dd>
        </div>
        <div
          v-if="relationship.workCity"
          class="flex flex-col gap-0.5"
        >
          <dt class="text-sm text-muted">
            {{ t('huvela.people.directory.card.work_city') }}
          </dt>
          <dd class="text-default">
            {{ relationship.workCity }}
          </dd>
        </div>
        <div
          v-if="relationship.workEmail"
          class="flex flex-col gap-0.5"
        >
          <dt class="text-sm text-muted">
            {{ t('huvela.people.directory.card.work_email') }}
          </dt>
          <dd>
            <a
              :href="`mailto:${relationship.workEmail}`"
              class="break-all rounded-md text-highlighted hover:underline focus-visible:outline-2 focus-visible:outline-primary"
            >{{ relationship.workEmail }}</a>
          </dd>
        </div>
        <div
          v-if="relationship.workPhone"
          class="flex flex-col gap-0.5"
        >
          <dt class="text-sm text-muted">
            {{ t('huvela.people.directory.card.work_phone') }}
          </dt>
          <dd>
            <a
              :href="telOf(relationship.workPhone)"
              class="rounded-md text-highlighted tabular-nums hover:underline focus-visible:outline-2 focus-visible:outline-primary"
            >{{ relationship.workPhone }}</a>
          </dd>
        </div>
      </dl>
      <div>
        <UButton
          :to="chartLink(relationship)"
          :label="t('huvela.people.directory.card.in_chart')"
          icon="i-lucide-network"
          color="neutral"
          variant="outline"
        />
      </div>
    </section>

    <section
      v-if="hasPublished"
      class="flex flex-col gap-3"
    >
      <ImansSectionHeader
        :title="t('huvela.people.directory.card.about_title')"
        :description="t('huvela.people.directory.card.about_description')"
      />
      <p
        v-if="published.about"
        class="whitespace-pre-line text-default"
      >
        {{ published.about }}
      </p>
      <dl class="grid grid-cols-1 gap-x-6 gap-y-3 @3xl:grid-cols-2">
        <div
          v-if="birthday"
          class="flex flex-col gap-0.5"
        >
          <dt class="text-sm text-muted">
            {{ t('huvela.people.directory.card.birthday') }}
          </dt>
          <dd class="text-default">
            {{ birthday }}
          </dd>
        </div>
        <div
          v-if="published.personalPhone"
          class="flex flex-col gap-0.5"
        >
          <dt class="text-sm text-muted">
            {{ t('huvela.people.directory.card.personal_phone') }}
          </dt>
          <dd>
            <a
              :href="telOf(published.personalPhone)"
              class="rounded-md text-highlighted tabular-nums hover:underline focus-visible:outline-2 focus-visible:outline-primary"
            >{{ published.personalPhone }}</a>
          </dd>
        </div>
        <div
          v-if="published.languages?.length"
          class="flex flex-col gap-0.5"
        >
          <dt class="text-sm text-muted">
            {{ t('huvela.people.directory.card.languages') }}
          </dt>
          <dd class="text-default">
            <ul class="flex flex-col gap-0.5">
              <li
                v-for="language in published.languages"
                :key="language.code"
              >
                {{ languageName(language.code) }}<template v-if="language.level">
                  · {{ language.level }}
                </template>
              </li>
            </ul>
          </dd>
        </div>
        <div
          v-if="published.links?.length"
          class="flex flex-col gap-0.5"
        >
          <dt class="text-sm text-muted">
            {{ t('huvela.people.directory.card.links') }}
          </dt>
          <dd>
            <ul class="flex flex-col gap-0.5">
              <li
                v-for="link in published.links"
                :key="link.url"
              >
                <a
                  :href="link.url"
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  class="break-all rounded-md text-highlighted hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                >{{ link.label }}</a>
              </li>
            </ul>
          </dd>
        </div>
      </dl>
    </section>
  </div>
</template>
