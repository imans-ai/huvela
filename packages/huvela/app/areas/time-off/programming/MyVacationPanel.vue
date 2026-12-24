<script setup lang="ts">
/**
 * The worker's vacation (For me), phone-first and without tables: each lot in plain sentences, what
 * is being earned, the programmings with what waits for the worker, the agreement to accept (the
 * documents kernel's Acceptance dialog, then the programming completes), the 13th-advance election
 * and the "propose dates" form. Used by `/huvela/me/time-off/vacation` and by the time-off For me
 * page as a section.
 */
import { computed, ref } from 'vue';
import { AcceptanceDialog, type AcceptanceRequestView, useMyAcceptances } from '../../../kernel/documents';
import { HuvelaNothingForYou, HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';
import LotCard from './LotCard.vue';
import ProgrammingList from './ProgrammingList.vue';
import ThirteenthAdvanceCard from './ThirteenthAdvanceCard.vue';
import VacationForm from './VacationForm.vue';
import { placeableLots } from './logic';
import { useMyVacation } from './queries';
import type { LotRow, ProgrammingResult, ProgrammingRow, VacationOf } from './types';

const { t } = useI18n();
const toast = useToast();
const confirm = useImansConfirm();
const vacation = useMyVacation();
const acceptances = useMyAcceptances();

const formOpen = ref(false);
const formRelationship = ref<Extract<VacationOf, { status: 'supported' }> | null>(null);
const formLot = ref<string | null>(null);
const acceptOpen = ref(false);
const accepting = ref<{ request: AcceptanceRequestView; programming: ProgrammingRow } | null>(null);
const complete = useHuvelaCommand<Record<string, never>, ProgrammingResult>('POST', () => `/api/huvela/ui/time-off/vacation/me/programmings/${accepting.value?.programming.id ?? ''}/accept`);
const withdrawing = ref<ProgrammingRow | null>(null);
const withdraw = useHuvelaCommand<{ reason: string | null }, ProgrammingResult>('POST', () => `/api/huvela/ui/time-off/vacation/me/programmings/${withdrawing.value?.id ?? ''}/withdraw`);

const supported = (view: VacationOf): view is Extract<VacationOf, { status: 'supported' }> => view.status === 'supported';
const visible = (lots: readonly LotRow[]) => lots.filter(lot => lot.state !== 'closed' && (lot.state !== 'vested' || lot.available > 0 || lot.scheduled > 0));
const electionRequested = computed(() => formRelationship.value?.election?.state === 'requested');

function propose(view: Extract<VacationOf, { status: 'supported' }>, lot: LotRow | null) {
  formRelationship.value = view;
  formLot.value = lot?.id ?? null;
  formOpen.value = true;
}

async function act(item: ProgrammingRow) {
  if (item.state === 'awaiting_acceptance') {
    const request = acceptances.data?.pending.find(pending => pending.id === item.choicesAcceptanceId);
    if (!request) {
      toast.add({ title: t('huvela.time_off_programming.me.acceptance_missing'), color: 'warning', icon: 'i-lucide-circle-alert' });
      return;
    }
    accepting.value = { request, programming: item };
    acceptOpen.value = true;
    return;
  }
  const confirmed = await confirm({
    title: t('huvela.time_off_programming.me.withdraw_confirm.title'),
    description: t('huvela.time_off_programming.me.withdraw_confirm.description'),
    confirmLabel: t('huvela.time_off_programming.actions.manage'),
    destructive: true,
  });
  if (!confirmed) return;
  withdrawing.value = item;
  const done = await withdraw.run({ reason: null }, { expectedVersion: item.version });
  toast.add(done
    ? { title: t('huvela.time_off_programming.me.withdrawn'), color: 'success', icon: 'i-lucide-check' }
    : { title: withdraw.message ?? '', color: 'error', icon: 'i-lucide-circle-alert' });
  await vacation.refresh();
}

async function accepted() {
  const done = await complete.run({});
  toast.add(done
    ? { title: t(`huvela.time_off_programming.me.after_acceptance.${done.state === 'confirmed' ? 'confirmed' : 'waiting'}`), color: 'success', icon: 'i-lucide-check' }
    : { title: complete.message ?? '', color: 'error', icon: 'i-lucide-circle-alert' });
  await Promise.all([vacation.refresh(), acceptances.refresh()]);
}

async function saved(result: ProgrammingResult) {
  toast.add({ title: t(result.state === 'pending' ? 'huvela.time_off_programming.me.proposed' : 'huvela.time_off_programming.me.saved_draft'), color: 'success', icon: 'i-lucide-check' });
  await vacation.refresh();
}

const empty = computed(() => ({
  icon: 'i-lucide-sun',
  title: t('huvela.time_off_programming.me.empty.title'),
  description: t('huvela.time_off_programming.me.empty.description'),
}));
</script>

<template>
  <HuvelaRegion
    :query="vacation"
    :empty="empty"
  >
    <template #default="{ data }">
      <HuvelaNothingForYou
        v-if="!data.linked"
        :title="t('huvela.time_off_programming.me.not_linked.title')"
        :description="t('huvela.time_off_programming.me.not_linked.description')"
      />
      <div
        v-for="view in data.relationships"
        :key="view.relationshipId"
        class="flex flex-col gap-4"
      >
        <UAlert
          v-if="!supported(view)"
          color="neutral"
          variant="subtle"
          icon="i-lucide-info"
          :title="t('huvela.time_off_programming.me.unsupported.title')"
          :description="t('huvela.time_off_programming.me.unsupported.description')"
        />
        <template v-else>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <ImansSectionHeader
              :title="t('huvela.time_off_programming.me.lots_title')"
              :heading-level="2"
            />
            <UButton
              v-if="placeableLots(view.lots).length > 0"
              :label="t('huvela.time_off_programming.actions.propose')"
              icon="i-lucide-calendar-plus"
              color="primary"
              @click="propose(view, null)"
            />
          </div>
          <LotCard
            v-for="lot in visible(view.lots)"
            :key="lot.id"
            :lot="lot"
            show-actions
            @place="(chosen) => propose(view, chosen)"
          />
          <ThirteenthAdvanceCard
            :relationship-id="view.relationshipId"
            :election="view.election"
            :window="view.electionWindow"
            @changed="vacation.refresh()"
          />
          <template v-if="view.programmings.length > 0">
            <ImansSectionHeader
              :title="t('huvela.time_off_programming.me.programmings_title')"
              :heading-level="2"
            />
            <ProgrammingList
              :items="view.programmings"
              @act="act"
            />
          </template>
        </template>
      </div>
      <VacationForm
        v-if="formRelationship"
        v-model:open="formOpen"
        lens="self"
        :relationship-id="formRelationship.relationshipId"
        :lots="placeableLots(formRelationship.lots)"
        :lot-id="formLot"
        :election-requested="electionRequested"
        @saved="saved"
      />
      <AcceptanceDialog
        v-if="accepting"
        v-model:open="acceptOpen"
        :request="accepting.request"
        @accepted="accepted"
      />
    </template>
  </HuvelaRegion>
</template>
