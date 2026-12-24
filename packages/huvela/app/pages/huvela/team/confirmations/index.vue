<script setup lang="ts">
/**
 * The announcements my current direct reports were asked to confirm (`/huvela/team/confirmations`):
 * one row per live announcement with how many were asked, confirmed and still to confirm; each
 * opens its Follow-up List. One announcement at a time: there is no view of one person across
 * announcements.
 */
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTeamAnnouncements } from '../../../../areas/intranet';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.intranet.breadcrumbs.team_confirmations' }],
  permission: 'huvela.team.use',
});

const { t } = useI18n();
const team = useTeamAnnouncements();
</script>

<template>
  <ImansPage
    id="huvela-team-confirmations"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-list-checks"
        :title="t('huvela.intranet.breadcrumbs.team_confirmations')"
        :description="t('huvela.intranet.announcements.team.description')"
      />
    </template>
    <HuvelaRegion
      :query="team"
      :empty="{ icon: 'i-lucide-list-checks', title: t('huvela.intranet.announcements.team.empty_title'), description: t('huvela.intranet.announcements.team.empty_description') }"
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
              <span class="text-sm text-muted">
                {{ t('huvela.intranet.announcements.team.counts', { confirmed: item.confirmed, asked: item.asked, pending: item.pending }) }}<template v-if="item.issuer">
                  · {{ item.issuer }}
                </template>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
