<script setup lang="ts">
/**
 * Time off › Leaves (`/huvela/time-off/leaves`): the leave cases of the viewer's population
 * (sickness, accident and parental absences with their Benefit and Return Cases, what is due now
 * first) and, as a second tab, the Formalities still to do with the overdue ones first. Opening a
 * case (`?absence=<id>`) shows its leave panel and its Formalities. "Record a parental leave" opens
 * the parental form. A table from `@3xl`, one block per case below.
 */
import { computed, ref, watch } from 'vue';
import { FormalityList, type FormalityWorkItem, LEAVE_FILTERS, type LeaveCase, type LeaveFilter, LeavePanel, ParentalLeaveForm, benefitColor, formalityTitleKey, timingColor, useFormalityWorklist, useLeaveCases } from '../../../areas/time-off';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.time_off.nav.time_off', to: '/huvela/time-off' }, { labelKey: 'huvela.time_off.nav.leaves' }],
  permission: 'huvela.time_off.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const router = useRouter();
const session = useImansSession();
const KEY = 'huvela.time_off.leaves';

const tab = ref<'cases' | 'formalities'>(route.query.tab === 'formalities' ? 'formalities' : 'cases');
const filter = ref<LeaveFilter>('open');
const timing = ref<'overdue' | 'due_soon' | 'open'>('open');
const cases = useLeaveCases(filter);
const worklist = useFormalityWorklist(timing);
const parentalOpen = ref(false);
const canManage = computed(() => session.can('huvela.time_off.manage'));

watch(tab, (value) => {
  router.replace({ query: { ...route.query, tab: value } });
});

const selected = computed(() => (typeof route.query.absence === 'string' ? route.query.absence : null));
const tabs = computed(() => [
  { value: 'cases', label: t(`${KEY}.tabs.cases`) },
  { value: 'formalities', label: t(`${KEY}.tabs.formalities`) },
]);
const filterItems = computed(() => LEAVE_FILTERS.map(value => ({ value, label: t(`${KEY}.filters.${value}`) })));
const timingItems = computed(() => (['open', 'overdue', 'due_soon'] as const).map(value => ({ value, label: t(`huvela.time_off.formalities.filters.${value}`) })));

const columns = computed(() => [
  { accessorKey: 'personName', header: t(`${KEY}.columns.person`) },
  { accessorKey: 'category', header: t(`${KEY}.columns.category`) },
  { accessorKey: 'startsOn', header: t(`${KEY}.columns.dates`) },
  { accessorKey: 'benefitState', header: t(`${KEY}.columns.benefit`) },
  { id: 'attention', header: t(`${KEY}.columns.attention`) },
  { id: 'actions', header: '' },
]);
const formalityColumns = computed(() => [
  { accessorKey: 'personName', header: t(`${KEY}.columns.person`) },
  { accessorKey: 'code', header: t('huvela.time_off.formalities.columns.step') },
  { accessorKey: 'dueOn', header: t('huvela.time_off.formalities.columns.due') },
  { accessorKey: 'timing', header: t('huvela.time_off.formalities.columns.timing') },
  { id: 'actions', header: '' },
]);

const dates = (item: LeaveCase) => {
  const end = item.endsOn ?? item.expectedEnd;
  return t(`${KEY}.dates`, { from: format.date(item.startsOn), to: end ? format.date(end) : t(`${KEY}.open_end`) });
};

function attention(item: LeaveCase): string[] {
  const notes: string[] = [];
  if (item.benefitRequestDue) notes.push(t(`${KEY}.attention.benefit_due`));
  if (item.returnNotRecorded) notes.push(t(`${KEY}.attention.return_due`));
  if (item.certificatesWaiting > 0) notes.push(t(`${KEY}.attention.certificates`, item.certificatesWaiting));
  if (item.state === 'reported') notes.push(t(`${KEY}.attention.reported`));
  return notes;
}

function open(absenceId: string) {
  router.push({ query: { ...route.query, absence: absenceId } });
}

function close() {
  const query = { ...route.query };
  delete query.absence;
  router.push({ query });
}

const formalityAbsence = (item: FormalityWorkItem) => item.absenceId;

const empty = computed(() => ({ icon: 'i-lucide-stethoscope', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }));
const formalitiesEmpty = computed(() => ({ icon: 'i-lucide-list-checks', title: t('huvela.time_off.formalities.worklist_empty.title'), description: t('huvela.time_off.formalities.worklist_empty.description') }));
</script>

<template>
  <ImansPage
    id="huvela-time-off-leaves"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #filters>
          <UTabs
            v-model="tab"
            :items="tabs"
            :content="false"
          />
          <USelect
            v-if="tab === 'cases'"
            v-model="filter"
            :items="filterItems"
            :aria-label="t(`${KEY}.filter`)"
            class="w-full @3xl:w-56"
          />
          <USelect
            v-else
            v-model="timing"
            :items="timingItems"
            :aria-label="t('huvela.time_off.formalities.filter')"
            class="w-full @3xl:w-56"
          />
        </template>
        <template #actions>
          <UButton
            v-if="canManage"
            icon="i-lucide-baby"
            :label="t(`${KEY}.parental.form_title`)"
            @click="parentalOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <div class="flex flex-col gap-6">
      <section
        v-if="selected"
        class="flex flex-col gap-4 rounded-md border border-default bg-default p-4"
        :aria-label="t(`${KEY}.detail`)"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <UButton
            :label="t(`${KEY}.back`)"
            icon="i-lucide-arrow-left"
            color="neutral"
            variant="ghost"
            @click="close"
          />
          <UButton
            :to="`/huvela/time-off/absences/${selected}`"
            :label="t(`${KEY}.open_absence`)"
            color="neutral"
            variant="outline"
          />
        </div>
        <LeavePanel
          :key="selected"
          :absence-id="selected"
          @changed="cases.refresh()"
        />
        <FormalityList
          :key="`formalities-${selected}`"
          :absence-id="selected"
          :can-manage="canManage"
        />
      </section>

      <HuvelaRegion
        v-if="tab === 'cases'"
        :query="cases"
        :empty="empty"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data.items"
            :caption="t('huvela.time_off.nav.leaves')"
          >
            <template #table>
              <UTable
                :data="[...data.items]"
                :columns="columns"
                :caption="t('huvela.time_off.nav.leaves')"
              >
                <template #personName-cell="{ row }">
                  <span class="font-medium text-highlighted">{{ row.original.personName }}</span>
                </template>
                <template #category-cell="{ row }">
                  {{ t(`${KEY}.categories.${row.original.category}`) }}
                </template>
                <template #startsOn-cell="{ row }">
                  {{ dates(row.original) }}
                </template>
                <template #benefitState-cell="{ row }">
                  <UBadge
                    v-if="row.original.benefitState"
                    :label="t(`${KEY}.benefit_states.${row.original.benefitState}`)"
                    :color="benefitColor(row.original.benefitState)"
                    variant="subtle"
                  />
                </template>
                <template #attention-cell="{ row }">
                  <div class="flex flex-col">
                    <span
                      v-for="note in attention(row.original)"
                      :key="note"
                      class="text-sm text-warning"
                    >{{ note }}</span>
                  </div>
                </template>
                <template #actions-cell="{ row }">
                  <div class="flex justify-end">
                    <UButton
                      :label="t(`${KEY}.open`)"
                      :aria-label="t(`${KEY}.open_named`, { name: row.original.personName })"
                      color="neutral"
                      variant="outline"
                      @click="open(row.original.absenceId)"
                    />
                  </div>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex flex-col gap-2 py-3">
                <span class="font-medium text-highlighted">{{ row.personName }}</span>
                <span class="text-sm text-muted">{{ t(`${KEY}.categories.${row.category}`) }} · {{ dates(row) }}</span>
                <UBadge
                  v-if="row.benefitState"
                  class="self-start"
                  :label="t(`${KEY}.benefit_states.${row.benefitState}`)"
                  :color="benefitColor(row.benefitState)"
                  variant="subtle"
                />
                <span
                  v-for="note in attention(row)"
                  :key="note"
                  class="text-sm text-warning"
                >{{ note }}</span>
                <UButton
                  class="self-start"
                  :label="t(`${KEY}.open`)"
                  color="neutral"
                  variant="outline"
                  @click="open(row.absenceId)"
                />
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>

      <HuvelaRegion
        v-else
        :query="worklist"
        :empty="formalitiesEmpty"
      >
        <template #default="{ data }">
          <p class="text-muted">
            {{ t('huvela.time_off.formalities.summary', { overdue: data.overdue, dueSoon: data.dueSoon }) }}
          </p>
          <HuvelaTable
            :data="data.items"
            :caption="t('huvela.time_off.formalities.title')"
          >
            <template #table>
              <UTable
                :data="[...data.items]"
                :columns="formalityColumns"
                :caption="t('huvela.time_off.formalities.title')"
              >
                <template #code-cell="{ row }">
                  {{ t(formalityTitleKey(row.original)) }}
                </template>
                <template #dueOn-cell="{ row }">
                  {{ row.original.dueOn ? format.date(row.original.dueOn) : t('huvela.time_off.formalities.no_deadline') }}
                </template>
                <template #timing-cell="{ row }">
                  <UBadge
                    :label="t(`huvela.time_off.formalities.timings.${row.original.timing}`)"
                    :color="timingColor(row.original.timing)"
                    variant="subtle"
                  />
                </template>
                <template #actions-cell="{ row }">
                  <div class="flex justify-end">
                    <UButton
                      v-if="formalityAbsence(row.original)"
                      :label="t(`${KEY}.open`)"
                      color="neutral"
                      variant="outline"
                      @click="open(formalityAbsence(row.original)!)"
                    />
                  </div>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex flex-col gap-2 py-3">
                <span class="font-medium text-highlighted">{{ t(formalityTitleKey(row)) }}</span>
                <span class="text-sm text-muted">{{ row.personName }}</span>
                <span class="text-sm text-muted">{{ row.dueOn ? format.date(row.dueOn) : t('huvela.time_off.formalities.no_deadline') }}</span>
                <UBadge
                  class="self-start"
                  :label="t(`huvela.time_off.formalities.timings.${row.timing}`)"
                  :color="timingColor(row.timing)"
                  variant="subtle"
                />
                <UButton
                  v-if="formalityAbsence(row)"
                  class="self-start"
                  :label="t(`${KEY}.open`)"
                  color="neutral"
                  variant="outline"
                  @click="open(formalityAbsence(row)!)"
                />
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
    </div>
    <ParentalLeaveForm
      v-model:open="parentalOpen"
      @saved="(absenceId) => { cases.refresh(); open(absenceId); }"
    />
  </ImansPage>
</template>
