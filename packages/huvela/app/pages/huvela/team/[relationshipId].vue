<script setup lang="ts">
/**
 * One report (`/huvela/team/[relationshipId]`): employment basics the viewer may read today, the
 * report's career history as their manager sees it (no exit reasons, pay changes without
 * amounts unless a Grant covers `compensation`), and "Start a Movement" for the types a manager may
 * request. Someone who is not (or no longer) the viewer's report is the no-access state.
 */
import { computed } from 'vue';
import { CareerHistory, StartMovementButton, TeamMemberScreen, useTeamMember } from '../../../areas/people';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.people.breadcrumbs.report', dynamic: true }],
  permission: 'huvela.team.use',
});

const { t } = useI18n();
const route = useRoute();
const relationshipId = computed(() => String(route.params.relationshipId));
const member = useTeamMember(relationshipId);
const history = computed(() => ({ view: 'team' as const, relationshipId: relationshipId.value }));
</script>

<template>
  <ImansPage
    id="huvela-team-relationshipId"
    width="medium"
    :title="member.data?.name ?? undefined"
  >
    <template
      v-if="member.data"
      #toolbar
    >
      <div class="flex justify-end">
        <StartMovementButton :relationship-id="relationshipId" />
      </div>
    </template>
    <div class="flex flex-col gap-8">
      <TeamMemberScreen :relationship-id="relationshipId" />
      <section
        v-if="member.data"
        class="flex flex-col gap-4"
        :aria-label="t('huvela.people.movements_history.title')"
      >
        <h2 class="text-lg font-semibold text-highlighted">
          {{ t('huvela.people.movements_history.title') }}
        </h2>
        <CareerHistory :source="history" />
      </section>
    </div>
  </ImansPage>
</template>
