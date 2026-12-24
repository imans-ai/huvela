<script setup lang="ts">
/**
 * Personnel administration → Time off → Absences (`/huvela/time-off/absences`): every absence the
 * viewer may see, by when it falls and its state. What a row shows of the type follows the viewer's
 * classes and the type's visibility. An absence is recorded from the Person Record's "Time off"
 * tab, where the Person and their relationships are known.
 */
import { AbsenceTable, useAbsences } from '../../../../areas/time-off';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.time_off.nav.time_off', to: '/huvela/time-off' }, { labelKey: 'huvela.time_off.nav.absences' }],
  permission: 'huvela.time_off.view',
});

type When = 'all' | 'current' | 'upcoming' | 'past';
type State = 'live' | 'reported' | 'cancelled' | 'all';

const { t } = useI18n();
const when = ref<When>('all');
const state = ref<State>('live');
const list = useAbsences(() => ({ when: when.value === 'all' ? null : when.value, state: state.value }));

const whenItems = computed(() => (['all', 'current', 'upcoming', 'past'] as const).map(value => ({ value, label: t(`huvela.time_off.absences.filters.when.${value}`) })));
const stateItems = computed(() => (['live', 'reported', 'cancelled', 'all'] as const).map(value => ({ value, label: t(`huvela.time_off.absences.filters.state.${value}`) })));

const empty = computed(() => ({
  icon: 'i-lucide-calendar-off',
  title: t('huvela.time_off.absences.list.empty.title'),
  description: t('huvela.time_off.absences.list.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-time-off-absences"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-calendar-off"
        :title="t('huvela.time_off.nav.absences')"
        :description="t('huvela.time_off.absences.list.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #filters>
          <USelect
            v-model="when"
            :items="whenItems"
            :aria-label="t('huvela.time_off.absences.filters.when.label')"
          />
          <USelect
            v-model="state"
            :items="stateItems"
            :aria-label="t('huvela.time_off.absences.filters.state.label')"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="list"
      :empty="empty"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-2">
          <AbsenceTable
            :rows="data.items"
            :caption="t('huvela.time_off.nav.absences')"
          />
          <p
            v-if="data.truncated"
            class="text-sm text-muted"
          >
            {{ t('huvela.time_off.absences.list.truncated') }}
          </p>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
