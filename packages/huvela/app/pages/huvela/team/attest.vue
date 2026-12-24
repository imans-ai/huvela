<script setup lang="ts">
/**
 * Recording a "told in person" session (`/huvela/team/attest`): the announcements my current direct
 * reports were asked to confirm; choosing one opens its Follow-up List, where the session is
 * recorded for the people ticked one by one. It never confirms for anyone.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { useTeamAnnouncements } from '../../../areas/intranet';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.intranet.breadcrumbs.attest' }],
  permission: 'huvela.intranet.attest',
});

const { t } = useI18n();
const team = useTeamAnnouncements();
</script>

<template>
  <ImansPage
    id="huvela-team-attest"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-message-circle"
        :title="t('huvela.intranet.breadcrumbs.attest')"
        :description="t('huvela.intranet.announcements.attest.page_description')"
      />
    </template>
    <HuvelaRegion
      :query="team"
      :empty="{ icon: 'i-lucide-message-circle', title: t('huvela.intranet.announcements.team.empty_title'), description: t('huvela.intranet.announcements.team.empty_description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col divide-y divide-default">
          <li
            v-for="item in data.announcements"
            :key="item.id"
          >
            <NuxtLink
              :to="`/huvela/team/confirmations/${item.id}`"
              class="flex min-h-16 flex-col gap-1 rounded-md px-2 py-3 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
            >
              <span class="font-medium text-highlighted">{{ item.title }}</span>
              <span class="text-sm text-muted">{{ t('huvela.intranet.announcements.team.counts', { confirmed: item.confirmed, asked: item.asked, pending: item.pending }) }}</span>
            </NuxtLink>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
