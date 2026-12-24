<script setup lang="ts">
/**
 * Settings → Calendars: per Establishment (or the whole Legal Entity) and year, the year as a grid
 * of months (with a list twin) showing each day's kind and each holiday with its source, where
 * municipal holidays are unknown, and the Organization's own days, which an authorised user adds
 * and removes from a day of the grid. The pickers hide themselves while there is one choice.
 */
import { CalendarYearPanel, useCalendarStructure } from '../../../kernel/calendar';
import { HuvelaRegion, watchScreenData } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.calendar.nav.calendars' }],
  permission: 'huvela.calendar.view',
});

const { t } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.calendar.manage'));

const structure = useCalendarStructure();
const legalEntityId = ref('');
const establishmentId = ref('');
const thisYear = useState('huvela-calendar-current-year', () => new Date().getFullYear()).value;
const year = ref(thisYear);
const years = [thisYear - 1, thisYear, thisYear + 1].map(value => ({ value, label: String(value) }));

// Several Legal Entities show a picker that starts empty; open the first one so the page has a calendar.
watchScreenData(() => structure.data?.legalEntities[0]?.id, (first) => {
  if (first && !legalEntityId.value) legalEntityId.value = first;
});

watch(legalEntityId, () => {
  establishmentId.value = '';
});

const selection = computed(() => ({ legalEntityId: legalEntityId.value, establishmentId: establishmentId.value || null, year: year.value }));

const empty = computed(() => ({
  icon: 'i-lucide-calendar-days',
  title: t('huvela.calendar.page.no_structure.title'),
  description: t('huvela.calendar.page.no_structure.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-calendar"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #leading>
          <div class="flex flex-wrap items-end gap-4">
            <StructurePicker
              v-model="legalEntityId"
              kind="legal_entity"
              name="legalEntityId"
              :label="t('huvela.calendar.fields.legal_entity')"
            />
            <StructurePicker
              v-model="establishmentId"
              kind="establishment"
              name="establishmentId"
              :legal-entity-id="legalEntityId"
              :label="t('huvela.calendar.fields.establishment')"
              :none-label="t('huvela.calendar.page.whole_legal_entity')"
            />
            <UFormField
              name="year"
              :label="t('huvela.calendar.fields.year')"
            >
              <USelect
                v-model="year"
                :items="years"
              />
            </UFormField>
          </div>
        </template>
      </ImansToolbar>
    </template>
    <p class="text-muted">
      {{ t('huvela.calendar.page.intro') }}
    </p>
    <HuvelaRegion
      :query="structure"
      :empty="empty"
    >
      <template #default>
        <CalendarYearPanel
          v-if="legalEntityId"
          :selection="selection"
          :can-manage="canManage"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
