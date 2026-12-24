<script setup lang="ts">
/**
 * Personnel administration → Time off (`/huvela/time-off`): the overview. Who is away today, as the
 * viewer may see it, and the way to every absence. Leaves,
 * certificates, balances and gaps have their own pages.
 */
import { AbsenceTable, useAbsences } from '../../../areas/time-off';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.time_off.nav.time_off' }],
  permission: 'huvela.time_off.view',
});

const { t } = useI18n();
const awayToday = useAbsences({ when: 'current' });

const empty = computed(() => ({
  icon: 'i-lucide-calendar-check',
  title: t('huvela.time_off.overview.away_today.empty.title'),
  description: t('huvela.time_off.overview.away_today.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-time-off"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-calendar-off"
        :title="t('huvela.time_off.nav.time_off')"
        :description="t('huvela.time_off.overview.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            :label="t('huvela.time_off.nav.absences')"
            icon="i-lucide-list"
            color="neutral"
            variant="outline"
            to="/huvela/time-off/absences"
          />
        </template>
      </ImansToolbar>
    </template>
    <UCard>
      <ImansSectionHeader
        :title="t('huvela.time_off.overview.away_today.title')"
        :description="t('huvela.time_off.overview.away_today.description')"
        :level="2"
      />
      <HuvelaRegion
        :query="awayToday"
        :empty="empty"
      >
        <template #default="{ data }">
          <AbsenceTable
            :rows="data.items"
            :caption="t('huvela.time_off.overview.away_today.title')"
          />
        </template>
      </HuvelaRegion>
    </UCard>
  </ImansPage>
</template>
