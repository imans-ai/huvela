<script setup lang="ts">
/**
 * My roster (`/huvela/me/time/roster`): my planned days and, when
 * my Crew shows it, my Crew's published roster; and my Overtime Authorisations, which I ask ahead
 * and my manager decides. Built for a phone: one column of large rows.
 */
import { computed, ref } from 'vue';
import { MyRoster, OvertimeForm, OvertimeList, localDate, useMyRoster, useOvertime } from '../../../../areas/worktime';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.timeclock.nav.my_time', to: '/huvela/me/time' }, { labelKey: 'huvela.worktime.breadcrumbs.my_roster' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const KEY = 'huvela.worktime.rosters';
const today = localDate();
const asking = ref(false);
const mine = useMyRoster(() => ({ from: today }));
const overtime = useOvertime('me');
const me = computed(() => (mine.data?.relationships ?? []).map(item => ({ relationshipId: item.relationshipId, name: item.crew?.rows.find(row => row.self)?.name ?? t(`${KEY}.overtime.myself`) })));
</script>

<template>
  <ImansPage
    id="huvela-me-time-roster"
    width="semi"
  >
    <div class="flex flex-col gap-8">
      <MyRoster :today="today" />
      <section class="flex flex-col gap-4">
        <ImansSectionHeader :title="t(`${KEY}.overtime.title`)">
          <template #actions>
            <UButton
              icon="i-lucide-clock-plus"
              :disabled="me.length === 0"
              @click="asking = true"
            >
              {{ t(`${KEY}.overtime.ask`) }}
            </UButton>
          </template>
        </ImansSectionHeader>
        <OvertimeList lens="me" />
        <OvertimeForm
          v-model:open="asking"
          :people="me"
          :today="today"
          @saved="overtime.refresh()"
        />
      </section>
    </div>
  </ImansPage>
</template>
