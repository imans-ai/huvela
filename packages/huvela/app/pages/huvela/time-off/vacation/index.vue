<script setup lang="ts">
/**
 * Vacation (`/huvela/time-off/vacation`): the programming board, the vacation-at-risk list and HR's
 * lists (to program, waiting for the worker, notice to issue). Placing a period needs
 * `huvela.time_off.program`; proceeding past an exception, the override. Collective Absences and
 * Blackout Periods have their own page, linked from the toolbar.
 */
import { computed, ref } from 'vue';
import {
  type BoardRow, type LotRow, ProgrammingBoard, ProgrammingList, type RiskItem, RiskList, VacationForm, placeableLots, rangeOf, useProgrammingBoard,
  useProgrammingWorklist, useVacationOf, useVacationRisks,
} from '../../../../areas/time-off';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.time_off.nav.vacation' }],
  permission: 'huvela.time_off.view',
});

const { t } = useI18n();
const toast = useToast();
const session = useImansSession();
const canProgram = computed(() => session.can('huvela.time_off.program'));
const canOverride = computed(() => session.can('huvela.time_off.override'));

const tab = ref<'board' | 'risks' | 'worklist'>('board');
const tabs = computed(() => [
  { value: 'board', label: t('huvela.time_off_programming.page.tabs.board') },
  { value: 'risks', label: t('huvela.time_off_programming.page.tabs.risks') },
  { value: 'worklist', label: t('huvela.time_off_programming.page.tabs.worklist') },
]);

const firstMonth = ref(new Date().toISOString().slice(0, 7));
const board = useProgrammingBoard(() => ({ ...rangeOf(firstMonth.value, 12), legalEntityId: null, unitId: null }));
// These tabs are not part of the initial board; keep their data out of the SSR payload.
const risks = useVacationRisks(() => ({ legalEntityId: null, unitId: null }), 'hr', false);
const worklist = useProgrammingWorklist(() => null, false);

const formOpen = ref(false);
const target = ref<{ relationshipId: string; lots: readonly LotRow[]; lotId: string | null } | null>(null);
const vacationOf = useVacationOf('hr');

function placeFromBoard(row: BoardRow, lot: LotRow | null) {
  target.value = { relationshipId: row.relationshipId, lots: placeableLots(row.lots), lotId: lot?.id ?? null };
  formOpen.value = true;
}

async function placeFromRisk(item: RiskItem) {
  const view = await vacationOf(item.relationshipId);
  if (!view || view.status !== 'supported') {
    toast.add({ title: t('huvela.time_off_programming.page.load_failed'), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  target.value = { relationshipId: item.relationshipId, lots: placeableLots(view.lots), lotId: item.lotId };
  formOpen.value = true;
}

async function saved() {
  toast.add({ title: t('huvela.time_off_programming.page.programmed'), color: 'success', icon: 'i-lucide-check' });
  await Promise.all([board.refresh(), risks.refresh(), worklist.refresh()]);
}

function shift(delta: number) {
  const [year, month] = firstMonth.value.split('-').map(Number) as [number, number];
  firstMonth.value = new Date(Date.UTC(year, month - 1 + delta, 1)).toISOString().slice(0, 7);
}

const boardEmpty = computed(() => ({ icon: 'i-lucide-sun', title: t('huvela.time_off_programming.board.empty.title'), description: t('huvela.time_off_programming.board.empty.description') }));
const risksEmpty = computed(() => ({ icon: 'i-lucide-calendar-check', title: t('huvela.time_off_programming.risk.empty.title'), description: t('huvela.time_off_programming.risk.empty.description') }));
const worklistEmpty = computed(() => ({ icon: 'i-lucide-list-checks', title: t('huvela.time_off_programming.worklist.empty.title'), description: t('huvela.time_off_programming.worklist.empty.description') }));
</script>

<template>
  <ImansPage
    id="huvela-time-off-vacation"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-sun"
        :title="t('huvela.time_off.nav.vacation')"
        :description="t('huvela.time_off_programming.page.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #filters>
          <UTabs
            v-model="tab"
            :items="tabs"
            :content="false"
          />
        </template>
        <template #actions>
          <template v-if="tab === 'board'">
            <UButton
              :label="t('huvela.time_off_programming.board.previous')"
              icon="i-lucide-chevron-left"
              color="neutral"
              variant="outline"
              @click="shift(-3)"
            />
            <UButton
              :label="t('huvela.time_off_programming.board.next')"
              trailing-icon="i-lucide-chevron-right"
              color="neutral"
              variant="outline"
              @click="shift(3)"
            />
          </template>
          <UButton
            :label="t('huvela.time_off_collective.page.title')"
            icon="i-lucide-factory"
            color="neutral"
            variant="outline"
            to="/huvela/time-off/collective"
          />
        </template>
      </ImansToolbar>
    </template>

    <HuvelaRegion
      v-if="tab === 'board'"
      :query="board"
      :empty="boardEmpty"
    >
      <template #default="{ data }">
        <ProgrammingBoard
          :board="data"
          @place="placeFromBoard"
        />
      </template>
    </HuvelaRegion>

    <HuvelaRegion
      v-else-if="tab === 'risks'"
      :query="risks"
      :empty="risksEmpty"
    >
      <template #default="{ data }">
        <RiskList
          :items="data.items"
          :can-program="canProgram"
          @program="placeFromRisk"
        />
      </template>
    </HuvelaRegion>

    <HuvelaRegion
      v-else
      :query="worklist"
      :empty="worklistEmpty"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <section
            v-for="list in (['toProgram', 'awaitingAcceptance', 'noticeToIssue', 'pending'] as const)"
            :key="list"
          >
            <template v-if="data[list].length > 0">
              <ImansSectionHeader
                :title="t(`huvela.time_off_programming.worklist.${list}`, { count: data[list].length }, data[list].length)"
                :heading-level="2"
              />
              <ProgrammingList
                :items="data[list]"
                link-base="/huvela/time-off/vacation"
                show-person
              />
            </template>
          </section>
        </div>
      </template>
    </HuvelaRegion>

    <VacationForm
      v-if="target"
      v-model:open="formOpen"
      lens="hr"
      :relationship-id="target.relationshipId"
      :lots="target.lots"
      :lot-id="target.lotId"
      :can-override="canOverride"
      election-requested
      @saved="saved"
    />
  </ImansPage>
</template>
