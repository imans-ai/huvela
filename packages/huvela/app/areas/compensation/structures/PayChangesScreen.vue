<script setup lang="ts">
/**
 * The Off-cycle Pay Changes page body (`/huvela/compensation/pay-changes`): the changes the viewer
 * reaches, open ones first by default, each with its person, date, proposed pay, state and the
 * review it was sent with (warnings, never a refusal). A draft is revised, sent to its route (the
 * compensation specialist, plus the budget authority for an exception) or withdrawn; a pending one
 * is withdrawn with its Approval Case. `?change=<id>` opens one change's detail, as the Inbox links
 * it. A change is started from a worklist row of the Compensation overview.
 *
 * The proposal and the justification are planning data: a viewer whose rule does not carry
 * `compensation_planning` sees the row with the figures hidden.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable, useHuvelaCommand } from '../../../kernel/screens';
import OffCycleChangeForm from './OffCycleChangeForm.vue';
import OffCycleWithdrawForm from './OffCycleWithdrawForm.vue';
import { type OffCycleChangeView, type OffCycleState, formatMoney } from './model';
import { useOffCycleChanges } from './queries';

const OPEN: readonly OffCycleState[] = ['draft', 'pending'];

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const today = new Date().toISOString().slice(0, 10);
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));

const filter = ref<'open' | 'all'>('open');
const tabs = computed(() => [
  { value: 'open', label: t('huvela.compensation.structures.off_cycle.filter_open') },
  { value: 'all', label: t('huvela.compensation.structures.off_cycle.filter_all') },
]);
const changes = useOffCycleChanges(() => (filter.value === 'open' ? OPEN : []));

const selectedId = computed(() => (typeof route.query.change === 'string' ? route.query.change : null));
const selected = computed(() => (changes.data ?? []).find(change => change.id === selectedId.value) ?? null);

const STATE_COLOR: Record<OffCycleState, 'neutral' | 'info' | 'success' | 'error' | 'warning'> = {
  draft: 'neutral',
  pending: 'info',
  approved: 'success',
  rejected: 'error',
  withdrawn: 'neutral',
};

function proposedPay(change: OffCycleChangeView): string {
  const amount = change.proposal?.basePay.amount;
  const currency = change.proposal?.basePay.currency;
  if (typeof amount !== 'string') return t('huvela.compensation.structures.off_cycle.hidden');
  return typeof currency === 'string' && currency !== '' ? formatMoney(amount, currency, locale.value) : amount;
}

function reviewLine(change: OffCycleChangeView): string {
  if (!change.review) return change.proposal ? '—' : t('huvela.compensation.structures.off_cycle.hidden');
  const count = change.review.warnings.length;
  return count === 0 ? t('huvela.compensation.structures.off_cycle.no_warnings') : t('huvela.compensation.structures.off_cycle.warnings', { count }, count);
}

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.compensation.structures.worklists.person') },
  { id: 'date', header: t('huvela.compensation.structures.off_cycle.effective_date') },
  { id: 'pay', header: t('huvela.compensation.structures.off_cycle.amount') },
  { id: 'state', header: t('huvela.compensation.structures.off_cycle.state') },
  { id: 'review', header: t('huvela.compensation.structures.off_cycle.review') },
  { id: 'actions', header: '' },
]);

const editOpen = ref(false);
const withdrawOpen = ref(false);
const acting = ref<OffCycleChangeView | null>(null);
const actionError = ref<string | null>(null);

function edit(change: OffCycleChangeView) {
  acting.value = change;
  editOpen.value = true;
}

function startWithdraw(change: OffCycleChangeView) {
  acting.value = change;
  withdrawOpen.value = true;
}

function select(change: OffCycleChangeView) {
  void router.replace({ query: { ...route.query, change: change.id } });
}

const submit = useHuvelaCommand<Record<string, never>, OffCycleChangeView>('POST', () => `/api/huvela/ui/compensation/pay-changes/${acting.value?.id ?? ''}/submit`);

async function send(change: OffCycleChangeView) {
  acting.value = change;
  actionError.value = null;
  const done = await submit.run({}, { expectedVersion: change.version });
  if (!done) {
    actionError.value = submit.message ?? null;
    return;
  }
  await changes.refresh();
}

async function onSaved() {
  await changes.refresh();
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <ImansToolbar>
      <template #filters>
        <UTabs
          v-model="filter"
          :items="tabs"
          :content="false"
        />
      </template>
    </ImansToolbar>
    <ImansFormError :message="actionError" />
    <section
      v-if="selected"
      class="flex flex-col gap-3 rounded-md border border-default p-4"
      :aria-label="t('huvela.compensation.structures.off_cycle.detail_label', { name: selected.name })"
    >
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="font-medium text-highlighted">
          {{ selected.name }}
        </h2>
        <UBadge
          :label="t(`huvela.compensation.structures.off_cycle.states.${selected.state}`)"
          :color="STATE_COLOR[selected.state]"
          variant="subtle"
        />
      </div>
      <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        <dt class="text-muted">
          {{ t('huvela.compensation.structures.off_cycle.effective_date') }}
        </dt>
        <dd>{{ formatDate(selected.effectiveDate) }}</dd>
        <dt class="text-muted">
          {{ t('huvela.compensation.structures.off_cycle.amount') }}
        </dt>
        <dd class="tabular-nums">
          {{ proposedPay(selected) }}
        </dd>
        <dt class="text-muted">
          {{ t('huvela.compensation.structures.off_cycle.justification') }}
        </dt>
        <dd class="whitespace-pre-line">
          {{ selected.justification ?? t('huvela.compensation.structures.off_cycle.hidden') }}
        </dd>
      </dl>
      <ul
        v-if="selected.review && selected.review.warnings.length > 0"
        class="flex flex-col gap-2"
        :aria-label="t('huvela.compensation.structures.review.warnings_label')"
      >
        <li
          v-for="(warning, index) in selected.review.warnings"
          :key="`${warning.code}:${index}`"
          class="flex items-start gap-2 text-sm"
        >
          <UIcon
            name="i-lucide-triangle-alert"
            class="mt-0.5 size-4 shrink-0 text-warning"
          />
          <span>{{ t(`huvela.compensation.structures.review.warnings.${warning.code}`, { ...warning.params }) }}</span>
        </li>
      </ul>
      <UButton
        v-if="selected.movementId"
        class="self-start"
        :to="`/huvela/people/${selected.personId}`"
        :label="t('huvela.compensation.structures.off_cycle.open_record')"
        icon="i-lucide-user"
        color="neutral"
        variant="outline"
      />
    </section>
    <HuvelaRegion
      :query="changes"
      :empty="{ icon: 'i-lucide-wallet', title: t('huvela.compensation.structures.off_cycle.empty.title'), description: t('huvela.compensation.structures.off_cycle.empty.description') }"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t('huvela.compensation.structures.nav.pay_changes')"
        >
          <template #table>
            <UTable
              :data="[...data]"
              :columns="columns"
              :caption="t('huvela.compensation.structures.nav.pay_changes')"
            >
              <template #name-cell="{ row }">
                <UButton
                  :label="row.original.name"
                  :aria-label="t('huvela.compensation.structures.open_named', { name: row.original.name })"
                  color="neutral"
                  variant="link"
                  @click="select(row.original)"
                />
              </template>
              <template #date-cell="{ row }">
                {{ formatDate(row.original.effectiveDate) }}
              </template>
              <template #pay-cell="{ row }">
                <span class="tabular-nums">{{ proposedPay(row.original) }}</span>
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  :label="t(`huvela.compensation.structures.off_cycle.states.${row.original.state}`)"
                  :color="STATE_COLOR[row.original.state]"
                  variant="subtle"
                />
              </template>
              <template #review-cell="{ row }">
                <span class="text-sm text-muted">{{ reviewLine(row.original) }}</span>
              </template>
              <template #actions-cell="{ row }">
                <div class="flex justify-end gap-2">
                  <UButton
                    v-if="row.original.state === 'draft' && row.original.proposal"
                    :label="t('huvela.compensation.structures.edit')"
                    :aria-label="t('huvela.compensation.structures.edit_named', { name: row.original.name })"
                    color="neutral"
                    variant="outline"
                    @click="edit(row.original)"
                  />
                  <UButton
                    v-if="row.original.state === 'draft'"
                    :label="t('huvela.compensation.structures.off_cycle.submit')"
                    icon="i-lucide-send"
                    :loading="submit.pending && acting?.id === row.original.id"
                    @click="send(row.original)"
                  />
                  <UButton
                    v-if="row.original.state === 'draft' || row.original.state === 'pending'"
                    :label="t('huvela.compensation.structures.off_cycle.withdraw')"
                    color="neutral"
                    variant="ghost"
                    @click="startWithdraw(row.original)"
                  />
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex min-h-16 flex-col gap-2">
              <button
                type="button"
                class="flex flex-col items-start gap-1 text-left"
                @click="select(row)"
              >
                <span class="font-medium text-highlighted">{{ row.name }}</span>
                <span class="text-sm text-muted">{{ formatDate(row.effectiveDate) }} · {{ proposedPay(row) }} · {{ t(`huvela.compensation.structures.off_cycle.states.${row.state}`) }}</span>
                <span class="text-xs text-muted">{{ reviewLine(row) }}</span>
              </button>
              <div class="flex flex-wrap gap-2">
                <UButton
                  v-if="row.state === 'draft' && row.proposal"
                  :label="t('huvela.compensation.structures.edit')"
                  color="neutral"
                  variant="outline"
                  @click="edit(row)"
                />
                <UButton
                  v-if="row.state === 'draft'"
                  :label="t('huvela.compensation.structures.off_cycle.submit')"
                  icon="i-lucide-send"
                  @click="send(row)"
                />
                <UButton
                  v-if="row.state === 'draft' || row.state === 'pending'"
                  :label="t('huvela.compensation.structures.off_cycle.withdraw')"
                  color="neutral"
                  variant="ghost"
                  @click="startWithdraw(row)"
                />
              </div>
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <OffCycleChangeForm
      v-if="acting"
      v-model:open="editOpen"
      :subject="{ relationshipId: acting.relationshipId, legalEntityId: acting.legalEntityId, name: acting.name }"
      :change="acting"
      :today="today"
      @saved="onSaved"
    />
    <OffCycleWithdrawForm
      v-if="acting"
      v-model:open="withdrawOpen"
      :change="acting"
      @saved="onSaved"
    />
  </div>
</template>
