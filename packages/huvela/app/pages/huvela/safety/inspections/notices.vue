<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../../kernel/screens';
import { useAccess } from '../../../../kernel/access';
import { PreventionCreateForm } from '../../../../areas/safety';
/**
 * Authority Notices (`/huvela/safety/inspections/notices`).
 */
definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.inspections', to: '/huvela/safety/inspections' }, { labelKey: 'huvela.safety.breadcrumbs.notices' }],
  permission: 'huvela.safety.view',
});

const { t } = useI18n();
const access = useAccess();
const list = useHuvelaQuery<{ id: string; authority: string; kind: string; receivedOn: string; deadlines: string[] }[]>('/api/huvela/ui/safety/notices', { isEmpty: rows => !rows.length });
</script>

<template>
  <ImansPage
    id="huvela-safety-inspections-notices"
    width="full"
  >
    <PreventionCreateForm
      v-if="access.mayOpen('huvela.safety.actions_manage')"
      record="notices"
      @saved="list.refresh()"
    />
    <HuvelaRegion :query="list">
      <template #default="{ data }">
        <ul class="grid gap-4">
          <li
            v-for="row in data"
            :key="row.id"
          >
            <p>{{ row.authority }} · {{ t(`huvela.safetyActions.notices.${row.kind}`) }}</p>
            <p>{{ row.receivedOn }}</p>
            <p>{{ t('huvela.safetyActions.deadlines', { dates: row.deadlines.join(', ') }) }}</p>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
