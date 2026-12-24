<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../../kernel/screens';
import { useAccess } from '../../../../kernel/access';
import { PreventionCreateForm } from '../../../../areas/safety';
/**
 * Inspections (`/huvela/safety/inspections`).
 */
definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.inspections' }],
  permission: 'huvela.safety.view',
});

const { t } = useI18n();
const access = useAccess();
const list = useHuvelaQuery<{ id: string; on: string; results: { label: string; result: string }[] }[]>('/api/huvela/ui/safety/inspections', { isEmpty: rows => !rows.length });
</script>

<template>
  <ImansPage
    id="huvela-safety-inspections"
    width="full"
  >
    <PreventionCreateForm
      v-if="access.mayOpen('huvela.safety.actions_manage')"
      record="inspections"
      @saved="list.refresh()"
    />
    <UButton
      to="/huvela/safety/inspections/notices"
      variant="ghost"
      :label="t('huvela.safety.breadcrumbs.notices')"
    />
    <HuvelaRegion :query="list">
      <template #default="{ data }">
        <ul class="grid gap-4">
          <li
            v-for="row in data"
            :key="row.id"
          >
            <p>{{ row.on }}</p>
            <ul>
              <li
                v-for="(item, index) in row.results"
                :key="index"
              >
                {{ item.label }} · {{ t(`huvela.safetyActions.results.${item.result}`) }}
              </li>
            </ul>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
