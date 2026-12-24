<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../../kernel/screens';
import { StructurePicker } from '../../../../kernel/structure';
/**
 * Periodic Duties (`/huvela/safety/inspections/duties`).
 */
definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.inspections', to: '/huvela/safety/inspections' }, { labelKey: 'huvela.safety.breadcrumbs.duties' }],
  permission: 'huvela.safety.view',
});

const { t } = useI18n();
const site = ref('');
interface Duty { id: string; code: string; due: string; state: string; slots: Record<string, string> | null }
const list = useHuvelaQuery<Duty[]>('/api/huvela/ui/safety/periodic-duties', {
  query: () => ({ establishmentId: site.value || undefined }), isEmpty: rows => !rows.length,
});
</script>

<template>
  <ImansPage
    id="huvela-safety-inspections-duties"
    width="full"
  >
    <div class="grid gap-4">
      <StructurePicker
        v-model="site"
        kind="establishment"
        name="establishmentId"
        :label="t('huvela.safetyProgrammes.establishment')"
      />
      <HuvelaRegion
        v-if="site"
        :query="list"
      >
        <template #default="{ data }">
          <ul class="grid gap-4">
            <li
              v-for="duty in data"
              :key="duty.id"
            >
              <h2>{{ t(`huvela.safetyProgrammes.codes.${duty.code}`, duty.code) }}</h2>
              <p>{{ duty.due }} · {{ t(`huvela.safetyProgrammes.states.${duty.state}`) }}</p>
              <dl v-if="duty.slots">
                <template
                  v-for="(state, slot) in duty.slots"
                  :key="slot"
                >
                  <dt>{{ t(`huvela.safetyProgrammes.slots.${slot}`) }}</dt>
                  <dd>{{ t(`huvela.safetyProgrammes.states.${state}`) }}</dd>
                </template>
              </dl>
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
