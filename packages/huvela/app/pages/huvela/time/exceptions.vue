<script setup lang="ts">
/**
 * Findings across the time specialist's population (`/huvela/time/exceptions`): the last two
 * months' days that need attention, worst first. With `huvela.time.treat`, warnings are
 * acknowledged in one tap and a day without marks can be marked "no absence"; the rest is resolved
 * where it belongs (treatment, absences, rosters, rules).
 */
import { computed } from 'vue';
import { AttentionList, useExceptions } from '../../../areas/worktime';
import { useAccess } from '../../../kernel/access';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.time_tracking', to: '/huvela/time' }, { labelKey: 'huvela.worktime.breadcrumbs.exceptions' }],
  permission: 'huvela.time.view',
});

const { t } = useI18n();
const KEY = 'huvela.worktime.results';
const { mayUse } = useAccess();
const rows = useExceptions();
const empty = computed(() => ({ icon: 'i-lucide-check-check', title: t(`${KEY}.attention.empty_title`), description: t(`${KEY}.attention.empty_exceptions`) }));
</script>

<template>
  <ImansPage
    id="huvela-time-exceptions"
    width="full"
    :title="t(`${KEY}.attention.exceptions_title`)"
    :description="t(`${KEY}.attention.exceptions_description`)"
  >
    <HuvelaRegion
      :query="rows"
      :empty="empty"
    >
      <template #default="{ data }">
        <AttentionList
          :rows="data"
          :acknowledge-as="mayUse('huvela.time.treat') ? 'time' : null"
          @changed="rows.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
