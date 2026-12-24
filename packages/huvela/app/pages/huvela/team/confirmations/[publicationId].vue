<script setup lang="ts">
/**
 * The line manager's Follow-up List of one confirmation-required announcement
 * (`/huvela/team/confirmations/[publicationId]`; ADR 0142 as amended): for current direct reports
 * only, as of today (never the chain, former reports or a former manager), one state each (not
 * opened yet; opened, not confirmed; confirmed; told in person; not applicable; with the qualifiers
 * no sign-in, kiosk only and follow-up paused) and the Acceptance of a linked policy. A segmented
 * bar on top filters the names below. Recording "told in person" opens its form. Every opening of
 * this list is written to the access log; there is no export or print.
 */
import { computed, ref } from 'vue';
import { AttestationForm, FollowUpList, useTeamFollowUp } from '../../../../areas/intranet';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.team', to: '/huvela/team' },
    { labelKey: 'huvela.intranet.breadcrumbs.team_confirmations', to: '/huvela/team/confirmations' },
    { labelKey: 'huvela.intranet.breadcrumbs.announcement' },
  ],
  permission: 'huvela.team.use',
});

const { t } = useI18n();
const route = useRoute();
const id = computed(() => String(route.params.publicationId));
const list = useTeamFollowUp(id);
const session = useImansSession();
const mayAttest = computed(() => session.can('huvela.intranet.attest'));
const attesting = ref(false);
const today = new Date().toISOString().slice(0, 10);
</script>

<template>
  <ImansPage
    id="huvela-team-confirmations-publicationId"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-list-checks"
        :title="list.data?.publication.title ?? t('huvela.intranet.breadcrumbs.team_confirmations')"
        :description="t('huvela.intranet.announcements.follow_up.manager_description')"
      />
    </template>
    <HuvelaRegion
      :query="list"
      :not-found="{ icon: 'i-lucide-list-checks', title: t('huvela.intranet.announcements.follow_up.not_found_title'), description: t('huvela.intranet.announcements.follow_up.not_found_description') }"
    >
      <template #default="{ data }">
        <HuvelaNothingForYou
          v-if="!data || data.people.length === 0"
          icon="i-lucide-users"
          :title="t('huvela.intranet.announcements.follow_up.no_reports_title')"
          :description="t('huvela.intranet.announcements.follow_up.no_reports_description')"
        />
        <div
          v-else
          class="flex flex-col gap-4"
        >
          <FollowUpList :view="data" />
          <UButton
            v-if="mayAttest && !data.publication.expired"
            class="self-start"
            color="neutral"
            variant="outline"
            icon="i-lucide-message-circle"
            :label="t('huvela.intranet.announcements.attest.open')"
            @click="attesting = true"
          />
          <AttestationForm
            v-model:open="attesting"
            :view="data"
            :today="today"
            @saved="list.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
