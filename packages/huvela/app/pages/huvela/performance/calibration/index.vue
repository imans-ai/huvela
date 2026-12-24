<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useCalibrationCommands, useCalibrationSessions, useCycles } from '../../../../areas/performance';
import { HuvelaRegion, useHuvelaQuery } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.performance.nav.overview', to: '/huvela/performance' }, { labelKey: 'huvela.performance.nav.calibration' }],
  permission: 'huvela.performance.calibrate',
});

const { t } = useI18n();
const sessions = useCalibrationSessions();
const cycles = useCycles();
const open = ref(false);
const name = ref('');
const cycleId = ref<string>();
const selected = ref<string[]>([]);
const choices = useHuvelaQuery<{ id: string; displayName: string; state: string | null }[]>('/api/huvela/ui/performance/calibration/candidates', { query: () => ({ cycleId: cycleId.value }) });
const reviews = computed(() => (choices.data ?? []).map(item => ({ value: item.id, label: item.displayName })));
const command = useCalibrationCommands();
watch(cycleId, () => {
  selected.value = [];
});

async function save() {
  if (!cycleId.value || !name.value.trim() || selected.value.length === 0) return;
  const created = await command.run({ action: 'save', cycleId: cycleId.value, name: name.value.trim(), reviewIds: selected.value });
  if (!created) return;
  open.value = false;
  await navigateTo(`/huvela/performance/calibration/${created.id}`);
}
</script>

<template>
  <ImansPage
    id="huvela-performance-calibration"
    width="full"
  >
    <div class="flex flex-col gap-4">
      <div>
        <UButton
          icon="i-lucide-plus"
          :label="t('huvela.performance.calibration.new_session')"
          @click="open = true"
        />
      </div>
      <HuvelaRegion
        :query="sessions"
        :empty="{ icon: 'i-lucide-scale', title: t('huvela.performance.calibration.no_sessions') }"
      >
        <template #default="{ data }">
          <ul class="flex flex-col gap-2">
            <li
              v-for="item in data"
              :key="item.id"
            >
              <UButton
                color="neutral"
                variant="outline"
                class="min-h-16 w-full justify-start"
                :to="`/huvela/${item.facilitates ? 'performance' : 'team'}/calibration/${item.id}`"
              >
                {{ item.name }}
                <UBadge :label="t(`huvela.performance.calibration.states.${item.state}`)" />
              </UButton>
            </li>
          </ul>
        </template>
      </HuvelaRegion>
      <ImansFormSlideover
        v-model:open="open"
        form-id="calibration-session"
        :title="t('huvela.performance.calibration.new_session')"
        :submit-label="t('huvela.performance.calibration.save')"
        :loading="command.pending"
      >
        <form
          id="calibration-session"
          class="flex flex-col gap-4"
          @submit.prevent="save"
        >
          <UFormField :label="t('huvela.performance.calibration.session_name')">
            <UInput
              v-model="name"
              class="w-full"
              required
              :maxlength="200"
            />
          </UFormField>
          <UFormField :label="t('huvela.performance.calibration.cycle')">
            <USelect
              v-model="cycleId"
              class="w-full"
              :items="(cycles.data ?? []).filter(item => item.state === 'running').map(item => ({ value: item.id, label: item.name }))"
            />
          </UFormField>
          <UFormField :label="t('huvela.performance.calibration.reviews')">
            <USelectMenu
              v-model="selected"
              class="w-full"
              value-key="value"
              :items="reviews"
              multiple
            />
          </UFormField>
          <ImansFormError :message="command.message ?? null" />
        </form>
      </ImansFormSlideover>
    </div>
  </ImansPage>
</template>
