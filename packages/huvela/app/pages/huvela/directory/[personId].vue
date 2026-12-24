<script setup lang="ts">
/**
 * The card of one colleague (`/huvela/directory/[personId]`): their public profile, as the
 * Directory shows it. Someone the viewer may not see in the Directory (outside the scope, under a
 * Visibility Restriction, not yet started or gone) is "not found", whatever the reason.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { ColleagueCard, useDirectoryCard } from '../../../areas/people';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.people.nav.directory', to: '/huvela/directory' }, { labelKey: 'huvela.people.breadcrumbs.colleague', dynamic: true }],
  permission: 'huvela.directory.view',
});

const { t } = useI18n();
const route = useRoute();
const personId = computed(() => String(route.params.personId));
const card = useDirectoryCard(personId);

const notFound = computed(() => ({
  icon: 'i-lucide-user-x',
  title: t('huvela.people.directory.card.not_found.title'),
  description: t('huvela.people.directory.card.not_found.description'),
  actionLabel: t('huvela.people.directory.card.not_found.action'),
  actionTo: '/huvela/directory',
}));
</script>

<template>
  <ImansPage
    id="huvela-directory-personId"
    width="medium"
    :title="card.data?.name"
  >
    <HuvelaRegion
      :query="card"
      :not-found="notFound"
    >
      <template #default="{ data }">
        <ColleagueCard :card="data" />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
