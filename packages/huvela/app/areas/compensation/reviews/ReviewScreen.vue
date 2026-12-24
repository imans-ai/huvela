<script setup lang="ts">
/**
 * One Compensation Review for compensation (`/huvela/compensation/reviews/[id]`), in the log's
 * tabs, `?tab=` in the URL:
 *
 * - Setup: the draft's form and Launch; after launch, what was frozen.
 * - Population: before launch the preview (who is in and why, where each row is planned); after,
 *   the frozen rows and the reconciliation items with keep, include or exclude.
 * - Planners and budget: each budget unit, its planner and sheet, its pools on the budget meter
 *   with the roll-up, and rebudget.
 * - Calibration: every row with its guideline, new pay and flags; start calibration; revise a row.
 * - Packages: per Legal Entity, submit the Decision Packages and follow their cases.
 * - Landing: release the ready rows, resolve stale or failed ones (keep or exclude), close.
 * - Letters: generated at approval, delivered with the Movement.
 *
 * Fields the viewer's rule does not carry come back absent and show as hidden, never as zero.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable, type CommandRunOptions, useHuvelaCommand } from '../../../kernel/screens';
import { useLegalEntities } from '../../../kernel/structure';
import { formatMoney } from '../structures/model';
import BudgetMeter from './BudgetMeter.vue';
import CalibrateForm from './CalibrateForm.vue';
import { type LandingState, type ReviewDetail, type ReviewRowView, type ReviewState, landingWorklist, nextStep } from './model';
import PackageSummary from './PackageSummary.vue';
import { usePopulationPreview, useReview, useReviewLetters, useReviewRows } from './queries';
import ReasonForm from './ReasonForm.vue';
import ReviewForm from './ReviewForm.vue';

const props = defineProps<{ reviewId: string }>();

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();

const review = useReview(() => props.reviewId);
const launched = computed(() => review.data !== undefined && review.data !== null && review.data.state !== 'draft');
const rows = useReviewRows(() => props.reviewId);
const preview = usePopulationPreview(() => props.reviewId);
const letters = useReviewLetters(() => props.reviewId);
const entities = useLegalEntities();
const entityName = (id: string) => {
  const entity = (entities.data ?? []).find(item => item.id === id);
  return entity ? entity.tradeName ?? entity.legalName : '';
};

const TABS = ['setup', 'population', 'budget', 'calibration', 'packages', 'landing', 'letters'] as const;
type Tab = (typeof TABS)[number];
const tab = computed<Tab>({
  get: () => (TABS as readonly string[]).includes(String(route.query.tab)) ? route.query.tab as Tab : 'setup',
  set: value => void router.replace({ query: { ...route.query, tab: value } }),
});
const tabs = computed(() => TABS.map(value => ({ value, label: t(`huvela.compensation.reviews.tabs.${value}`) })));

const STATE_COLOR: Record<ReviewState, 'neutral' | 'info' | 'success' | 'error' | 'warning'> = {
  draft: 'neutral',
  planning: 'info',
  calibration: 'info',
  in_approval: 'warning',
  approved: 'success',
  closed: 'neutral',
  cancelled: 'error',
};
const LANDING_COLOR: Record<LandingState, 'neutral' | 'info' | 'success' | 'error' | 'warning'> = {
  pending: 'neutral',
  ready: 'info',
  landed: 'success',
  stale: 'warning',
  awaiting_acceptance: 'info',
  excluded: 'neutral',
  failed: 'error',
  unchanged: 'neutral',
};

const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));
const money = (amount: string | null | undefined, currency: string | null) => (amount && currency ? formatMoney(amount, currency, locale.value) : t('huvela.compensation.reviews.hidden'));

async function refresh() {
  await Promise.all([review.refresh(), rows.refresh(), preview.refresh(), letters.refresh()]);
}

const actionError = ref<string | null>(null);
const step = computed(() => (review.data ? nextStep(review.data) : null));

const launch = useHuvelaCommand<Record<string, never>, unknown>('POST', () => `/api/huvela/ui/compensation/reviews/${props.reviewId}/launch`);
const calibration = useHuvelaCommand<Record<string, never>, unknown>('POST', () => `/api/huvela/ui/compensation/reviews/${props.reviewId}/calibration`);
const close = useHuvelaCommand<Record<string, never>, unknown>('POST', () => `/api/huvela/ui/compensation/reviews/${props.reviewId}/close`);
const reconcile = useHuvelaCommand<Record<string, never>, unknown>('POST', () => `/api/huvela/ui/compensation/reviews/${props.reviewId}/reconcile`);
const packages = useHuvelaCommand<{ legalEntityId: string }, unknown>('POST', () => `/api/huvela/ui/compensation/reviews/${props.reviewId}/packages`);
const releaseRows = useHuvelaCommand<{ rowIds: string[] }, unknown>('POST', () => '/api/huvela/ui/compensation/review-rows/release');

interface Runnable {
  run(input: never, options?: CommandRunOptions): Promise<unknown>;
  readonly message: string | undefined;
}

async function act(command: Runnable, input: unknown, versioned: boolean) {
  actionError.value = null;
  const done = await command.run(input as never, versioned && review.data ? { expectedVersion: review.data.version } : {});
  if (!done) {
    actionError.value = command.message ?? null;
    return;
  }
  await refresh();
}

const landingCounts = computed(() => Object.entries(review.data?.landing ?? {}) as [LandingState, number][]);
const readyRows = computed(() => (rows.data ?? []).filter(row => row.landing === 'ready'));
const worklist = computed(() => landingWorklist(rows.data ?? []));

const calibrating = ref<ReviewRowView | null>(null);
const calibrateOpen = ref(false);
function startCalibrate(row: ReviewRowView) {
  calibrating.value = row;
  calibrateOpen.value = true;
}

interface ReasonAction {
  title: string;
  submitLabel: string;
  path: string;
  body: Record<string, unknown>;
  field: 'reason' | 'note';
  amount: string | null;
  amountField?: 'absoluteAmount';
  expectedVersion: number | null;
}
const reasonAction = ref<ReasonAction | null>(null);
const reasonOpen = ref(false);
function ask(action: ReasonAction) {
  reasonAction.value = action;
  reasonOpen.value = true;
}

function askStale(row: ReviewRowView, resolution: 'keep' | 'exclude') {
  ask({
    title: t(`huvela.compensation.reviews.landing.${resolution}_title`, { name: row.name }),
    submitLabel: t(`huvela.compensation.reviews.landing.${resolution}`),
    path: `/api/huvela/ui/compensation/review-rows/${row.id}/resolve`,
    body: { resolution },
    field: 'reason',
    amount: null,
    expectedVersion: row.version,
  });
}

function askReplacement(row: ReviewRowView) {
  const label = t('huvela.compensation.reviews.features.replace');
  ask({ title: label, submitLabel: label, path: `/api/huvela/ui/compensation/review-rows/${row.id}/replace`,
    body: { components: {}, newJobId: row.newJobId, planningBand: row.planningBand, justification: row.justification },
    field: 'reason', amount: row.newAmount ?? '', amountField: 'absoluteAmount', expectedVersion: row.version });
}

function askItem(item: ReviewDetail['items'][number], resolution: 'keep' | 'include' | 'exclude') {
  ask({
    title: t(`huvela.compensation.reviews.items.${resolution}_title`, { name: item.name }),
    submitLabel: t(`huvela.compensation.reviews.items.${resolution}`),
    path: `/api/huvela/ui/compensation/review-items/${item.id}/resolve`,
    body: { resolution },
    field: 'note',
    amount: null,
    expectedVersion: item.version,
  });
}

function askRebudget(pool: { id: string; version: number; meter: { authorised: string } }, unit: string) {
  ask({
    title: t('huvela.compensation.reviews.budget.rebudget_title', { unit }),
    submitLabel: t('huvela.compensation.reviews.budget.rebudget'),
    path: `/api/huvela/ui/compensation/review-pools/${pool.id}/rebudget`,
    body: {},
    field: 'reason',
    amount: pool.meter.authorised,
    expectedVersion: pool.version,
  });
}

function askCancel(detail: ReviewDetail) {
  ask({
    title: t('huvela.compensation.reviews.cancel_title', { name: detail.name }),
    submitLabel: t('huvela.compensation.reviews.cancel'),
    path: `/api/huvela/ui/compensation/reviews/${detail.id}/cancel`,
    body: {},
    field: 'reason',
    amount: null,
    expectedVersion: detail.version,
  });
}

const rowColumns = computed(() => [
  { accessorKey: 'name', header: t('huvela.compensation.reviews.worksheet.person') },
  { id: 'current', header: t('huvela.compensation.reviews.worksheet.current') },
  { id: 'next', header: t('huvela.compensation.reviews.worksheet.new_pay') },
  { id: 'flags', header: t('huvela.compensation.reviews.worksheet.flags') },
  { id: 'landing', header: t('huvela.compensation.reviews.landing.state') },
  { id: 'actions', header: '' },
]);
const previewColumns = computed(() => [
  { accessorKey: 'name', header: t('huvela.compensation.reviews.worksheet.person') },
  { id: 'eligible', header: t('huvela.compensation.reviews.population.eligible') },
  { id: 'unit', header: t('huvela.compensation.reviews.population.unit') },
  { id: 'proration', header: t('huvela.compensation.reviews.population.proration') },
]);
const unitName = (detail: ReviewDetail, id: string | null) => detail.budgetUnits.find(unit => unit.id === id)?.name ?? '—';
</script>

<template>
  <HuvelaRegion :query="review">
    <template #default="{ data: detail }">
      <div class="flex flex-col gap-6">
        <div class="flex flex-wrap items-center gap-3">
          <h2 class="text-lg font-medium text-highlighted">
            {{ detail.name }}
          </h2>
          <UBadge
            :label="t(`huvela.compensation.reviews.states.${detail.state}`)"
            :color="STATE_COLOR[detail.state]"
            variant="subtle"
          />
          <span class="text-sm text-muted">{{ t('huvela.compensation.reviews.dates', { effective: formatDate(detail.effectiveDate), release: formatDate(detail.releaseDate) }) }}</span>
          <div class="ms-auto flex flex-wrap gap-2">
            <UButton
              v-if="step === 'launch'"
              :label="t('huvela.compensation.reviews.launch')"
              icon="i-lucide-rocket"
              :loading="launch.pending"
              @click="act(launch, {}, true)"
            />
            <UButton
              v-if="step === 'calibrate'"
              :label="t('huvela.compensation.reviews.start_calibration')"
              icon="i-lucide-sliders-horizontal"
              :loading="calibration.pending"
              @click="act(calibration, {}, true)"
            />
            <UButton
              v-if="step === 'close'"
              :label="t('huvela.compensation.reviews.close')"
              icon="i-lucide-check-check"
              :loading="close.pending"
              @click="act(close, {}, true)"
            />
            <UButton
              v-if="detail.state !== 'closed' && detail.state !== 'cancelled'"
              :label="t('huvela.compensation.reviews.cancel')"
              color="neutral"
              variant="ghost"
              @click="askCancel(detail)"
            />
          </div>
        </div>
        <ImansFormError :message="actionError" />
        <UTabs
          v-model="tab"
          :items="tabs"
          :content="false"
        />

        <section v-if="tab === 'setup'">
          <ReviewForm
            v-if="detail.state === 'draft'"
            :review="detail"
            @saved="refresh"
          />
          <dl
            v-else
            class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm"
          >
            <dt class="text-muted">
              {{ t('huvela.compensation.reviews.form.period_from') }}
            </dt>
            <dd>{{ formatDate(detail.periodFrom) }} – {{ formatDate(detail.periodTo) }}</dd>
            <dt class="text-muted">
              {{ t('huvela.compensation.reviews.form.legal_entities') }}
            </dt>
            <dd>{{ detail.legalEntityIds.map(entityName).join(', ') }}</dd>
            <dt class="text-muted">
              {{ t('huvela.compensation.reviews.form.components') }}
            </dt>
            <dd>{{ detail.components.map(key => t(`huvela.compensation.reviews.components.${key}`)).join(', ') }}</dd>
            <dt class="text-muted">
              {{ t('huvela.compensation.reviews.form.signal_source') }}
            </dt>
            <dd>{{ t(`huvela.compensation.reviews.signal_sources.${detail.signalSource}`) }}</dd>
            <dt class="text-muted">
              {{ t('huvela.compensation.reviews.form.over_budget') }}
            </dt>
            <dd>{{ t(`huvela.compensation.reviews.over_budget.${detail.settings.overBudget}`) }}</dd>
            <dt class="text-muted">
              {{ t('huvela.compensation.reviews.population.frozen') }}
            </dt>
            <dd>{{ t('huvela.compensation.reviews.population.count', { count: detail.participants }, detail.participants) }}</dd>
          </dl>
        </section>

        <section
          v-if="tab === 'population'"
          class="flex flex-col gap-4"
        >
          <template v-if="!launched">
            <HuvelaRegion
              :query="preview"
              :empty="{ icon: 'i-lucide-users', title: t('huvela.compensation.reviews.population.empty.title'), description: t('huvela.compensation.reviews.population.empty.description') }"
            >
              <template #default="{ data: view }">
                <p class="text-sm text-muted">
                  {{ t('huvela.compensation.reviews.population.summary', { eligible: view.eligible, hidden: view.hidden }) }}
                </p>
                <HuvelaTable
                  :data="view.rows"
                  :caption="t('huvela.compensation.reviews.tabs.population')"
                >
                  <template #table>
                    <UTable
                      :data="[...view.rows]"
                      :columns="previewColumns"
                      :caption="t('huvela.compensation.reviews.tabs.population')"
                    >
                      <template #eligible-cell="{ row }">
                        <div class="flex flex-col">
                          <span>{{ row.original.eligible ? t('huvela.compensation.reviews.population.in') : t('huvela.compensation.reviews.population.out') }}</span>
                          <span
                            v-if="row.original.reasons.length > 0"
                            class="text-xs text-muted"
                          >{{ row.original.reasons.map(reason => t(`huvela.compensation.reviews.reasons.${reason}`)).join(' · ') }}</span>
                          <span
                            v-if="row.original.note"
                            class="text-xs text-muted"
                          >{{ row.original.note }}</span>
                        </div>
                      </template>
                      <template #unit-cell="{ row }">
                        <div class="flex flex-col">
                          <span>{{ unitName(detail, row.original.budgetUnitId) }}</span>
                          <span
                            v-if="row.original.routedUpward"
                            class="text-xs text-muted"
                          >{{ row.original.plannedByCompensation ? t('huvela.compensation.reviews.population.by_compensation') : t('huvela.compensation.reviews.worksheet.routed_upward') }}</span>
                        </div>
                      </template>
                      <template #proration-cell="{ row }">
                        <span class="tabular-nums">{{ Math.round(Number(row.original.proration) * 100) }}%</span>
                      </template>
                    </UTable>
                  </template>
                  <template #card="{ row }">
                    <div class="flex min-h-16 flex-col gap-1">
                      <span class="font-medium text-highlighted">{{ row.name }}</span>
                      <span class="text-sm text-muted">{{ row.eligible ? t('huvela.compensation.reviews.population.in') : t('huvela.compensation.reviews.population.out') }} · {{ unitName(detail, row.budgetUnitId) }}</span>
                    </div>
                  </template>
                </HuvelaTable>
              </template>
            </HuvelaRegion>
          </template>
          <template v-else>
            <div class="flex flex-wrap items-center gap-3">
              <h2 class="font-medium text-highlighted">
                {{ t('huvela.compensation.reviews.items.title') }}
              </h2>
              <UButton
                :label="t('huvela.compensation.reviews.items.check')"
                icon="i-lucide-refresh-cw"
                color="neutral"
                variant="outline"
                :loading="reconcile.pending"
                @click="act(reconcile, {}, false)"
              />
            </div>
            <p
              v-if="detail.items.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.compensation.reviews.items.none') }}
            </p>
            <ul
              v-else
              class="flex flex-col divide-y divide-default"
            >
              <li
                v-for="item in detail.items"
                :key="item.id"
                class="flex min-h-16 flex-wrap items-center gap-3 py-2"
              >
                <div class="flex min-w-0 flex-1 flex-col">
                  <span class="font-medium text-highlighted">{{ item.name }}</span>
                  <span class="text-sm text-muted">{{ t(`huvela.compensation.reviews.item_kinds.${item.kind}`) }}</span>
                </div>
                <template v-if="item.state === 'open'">
                  <UButton
                    :label="t('huvela.compensation.reviews.items.keep')"
                    color="neutral"
                    variant="outline"
                    @click="askItem(item, 'keep')"
                  />
                  <UButton
                    v-if="item.kind === 'new_hire'"
                    :label="t('huvela.compensation.reviews.items.include')"
                    @click="askItem(item, 'include')"
                  />
                  <UButton
                    v-else
                    :label="t('huvela.compensation.reviews.items.exclude')"
                    color="neutral"
                    variant="outline"
                    @click="askItem(item, 'exclude')"
                  />
                </template>
                <UBadge
                  v-else
                  :label="t(`huvela.compensation.reviews.items.resolved_${item.resolution ?? 'keep'}`)"
                  color="neutral"
                  variant="subtle"
                />
              </li>
            </ul>
          </template>
        </section>

        <section
          v-if="tab === 'budget'"
          class="flex flex-col gap-4"
        >
          <p
            v-if="!launched"
            class="text-sm text-muted"
          >
            {{ t('huvela.compensation.reviews.budget.before_launch') }}
          </p>
          <article
            v-for="unit in detail.budgetUnits"
            :key="unit.id"
            class="flex flex-col gap-3 rounded-md border border-default p-4"
          >
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-medium text-highlighted">
                {{ unit.name }}
              </h2>
              <span class="text-sm text-muted">{{ t('huvela.compensation.reviews.worksheet.planner', { name: unit.plannerName }) }}</span>
              <UBadge
                v-if="unit.sheet"
                :label="t(`huvela.compensation.reviews.sheet_states.${unit.sheet.state}`)"
                color="neutral"
                variant="subtle"
              />
            </div>
            <div class="grid gap-4 @3xl:grid-cols-2">
              <div
                v-for="pool in unit.pools"
                :key="pool.id"
                class="flex flex-col gap-2"
              >
                <BudgetMeter
                  :meter="pool.meter"
                  :currency="pool.currency"
                  :label="t('huvela.compensation.reviews.worksheet.pool', { unit: unit.name, currency: pool.currency })"
                />
                <UButton
                  v-if="detail.state === 'planning' || detail.state === 'calibration'"
                  class="self-start"
                  :label="t('huvela.compensation.reviews.budget.rebudget')"
                  color="neutral"
                  variant="outline"
                  @click="askRebudget(pool, unit.name)"
                />
              </div>
            </div>
            <p
              v-for="rolled in unit.rollUp"
              :key="rolled.currency"
              class="text-sm tabular-nums text-muted"
            >
              {{ t('huvela.compensation.reviews.worksheet.rolled', { proposed: money(rolled.meter.proposed, rolled.currency), authorised: money(rolled.meter.authorised, rolled.currency) }) }}
            </p>
          </article>
        </section>

        <section
          v-if="tab === 'calibration' || tab === 'landing'"
          class="flex flex-col gap-4"
        >
          <template v-if="tab === 'landing'">
            <div class="flex flex-wrap items-center gap-3">
              <UBadge
                v-for="[state, count] in landingCounts"
                :key="state"
                :label="t('huvela.compensation.reviews.landing.count', { state: t(`huvela.compensation.reviews.landing_states.${state}`), count })"
                :color="LANDING_COLOR[state]"
                variant="subtle"
              />
              <UButton
                v-if="readyRows.length > 0"
                class="ms-auto"
                :label="t('huvela.compensation.reviews.landing.release', { count: readyRows.length }, readyRows.length)"
                icon="i-lucide-send"
                :loading="releaseRows.pending"
                @click="act(releaseRows, { rowIds: readyRows.map(row => row.id) }, false)"
              />
            </div>
            <ul
              v-if="worklist.length > 0"
              class="flex flex-col divide-y divide-default rounded-md border border-default"
              :aria-label="t('huvela.compensation.reviews.landing.worklist')"
            >
              <li
                v-for="row in worklist"
                :key="row.id"
                class="flex min-h-16 flex-wrap items-center gap-3 px-4 py-2"
              >
                <div class="flex min-w-0 flex-1 flex-col">
                  <span class="font-medium text-highlighted">{{ row.name }}</span>
                  <span class="text-sm text-muted">{{ t(`huvela.compensation.reviews.landing_states.${row.landing}`) }}</span>
                </div>
                <UButton
                  :label="t('huvela.compensation.reviews.landing.keep')"
                  @click="askStale(row, 'keep')"
                />
                <UButton
                  v-if="row.newAmount !== undefined"
                  :label="t('huvela.compensation.reviews.features.replace')"
                  color="neutral"
                  variant="outline"
                  @click="askReplacement(row)"
                />
                <UButton
                  :label="t('huvela.compensation.reviews.landing.exclude')"
                  color="neutral"
                  variant="outline"
                  @click="askStale(row, 'exclude')"
                />
              </li>
            </ul>
          </template>
          <HuvelaRegion
            :query="rows"
            :empty="{ icon: 'i-lucide-users', title: t('huvela.compensation.reviews.rows_empty.title'), description: t('huvela.compensation.reviews.rows_empty.description') }"
          >
            <template #default="{ data: list }">
              <HuvelaTable
                :data="list"
                :caption="t('huvela.compensation.reviews.worksheet.caption')"
              >
                <template #table>
                  <UTable
                    :data="[...list]"
                    :columns="rowColumns"
                    :caption="t('huvela.compensation.reviews.worksheet.caption')"
                  >
                    <template #current-cell="{ row }">
                      <span class="tabular-nums">{{ money(row.original.baseline?.amount, row.original.currency) }}</span>
                    </template>
                    <template #next-cell="{ row }">
                      <span class="tabular-nums">{{ row.original.newAmount === undefined ? t('huvela.compensation.reviews.hidden') : money(row.original.newAmount, row.original.currency) }}</span>
                    </template>
                    <template #flags-cell="{ row }">
                      <span class="text-xs text-muted">{{ (row.original.flags ?? []).map(flag => t(`huvela.compensation.reviews.flags.${flag}`)).join(' · ') || '—' }}</span>
                    </template>
                    <template #landing-cell="{ row }">
                      <UBadge
                        :label="t(`huvela.compensation.reviews.landing_states.${row.original.landing}`)"
                        :color="LANDING_COLOR[row.original.landing]"
                        variant="subtle"
                      />
                    </template>
                    <template #actions-cell="{ row }">
                      <UButton
                        v-if="tab === 'calibration' && detail.state === 'calibration' && row.original.landing === 'pending' && row.original.newAmount !== undefined"
                        :label="t('huvela.compensation.reviews.calibration.revise')"
                        color="neutral"
                        variant="outline"
                        @click="startCalibrate(row.original)"
                      />
                    </template>
                  </UTable>
                </template>
                <template #card="{ row }">
                  <div class="flex min-h-16 flex-col gap-1">
                    <span class="font-medium text-highlighted">{{ row.name }}</span>
                    <span class="text-sm tabular-nums text-muted">{{ money(row.baseline?.amount, row.currency) }} → {{ row.newAmount === undefined ? t('huvela.compensation.reviews.hidden') : money(row.newAmount, row.currency) }}</span>
                    <span class="text-xs text-muted">{{ t(`huvela.compensation.reviews.landing_states.${row.landing}`) }}</span>
                  </div>
                </template>
              </HuvelaTable>
            </template>
          </HuvelaRegion>
        </section>

        <section
          v-if="tab === 'packages'"
          class="flex flex-col gap-4"
        >
          <article
            v-for="entityId in detail.legalEntityIds"
            :key="entityId"
            class="flex flex-col gap-3"
          >
            <div class="flex flex-wrap items-center gap-3">
              <h2 class="font-medium text-highlighted">
                {{ entityName(entityId) }}
              </h2>
              <UButton
                v-if="detail.state === 'calibration' || detail.state === 'in_approval'"
                :label="t('huvela.compensation.reviews.package.submit')"
                icon="i-lucide-send"
                :loading="packages.pending"
                @click="act(packages, { legalEntityId: entityId }, false)"
              />
            </div>
            <PackageSummary
              v-for="pkg in detail.packages.filter(item => item.legalEntityId === entityId)"
              :key="pkg.id"
              :pkg="pkg"
              :entity-name="entityName(entityId)"
            />
            <p
              v-if="!detail.packages.some(item => item.legalEntityId === entityId)"
              class="text-sm text-muted"
            >
              {{ t('huvela.compensation.reviews.package.none') }}
            </p>
          </article>
        </section>

        <section
          v-if="tab === 'letters'"
          class="flex flex-col gap-4"
        >
          <HuvelaRegion
            :query="letters"
            :empty="{ icon: 'i-lucide-mail', title: t('huvela.compensation.reviews.letters.empty.title'), description: t('huvela.compensation.reviews.letters.empty.description') }"
          >
            <template #default="{ data: list }">
              <ul class="flex flex-col divide-y divide-default">
                <li
                  v-for="letter in list"
                  :key="letter.id"
                  class="flex min-h-16 flex-wrap items-center gap-3 py-2"
                >
                  <span class="flex-1 font-medium text-highlighted">{{ letter.name }}</span>
                  <UBadge
                    :label="letter.deliveredAt ? t('huvela.compensation.reviews.letters.delivered') : t('huvela.compensation.reviews.letters.waiting')"
                    :color="letter.deliveredAt ? 'success' : 'neutral'"
                    variant="subtle"
                  />
                </li>
              </ul>
            </template>
          </HuvelaRegion>
        </section>
      </div>
      <CalibrateForm
        v-if="calibrating"
        v-model:open="calibrateOpen"
        :row="calibrating"
        :components="detail.components"
        @saved="refresh"
      />
      <ReasonForm
        v-if="reasonAction"
        v-model:open="reasonOpen"
        :title="reasonAction.title"
        :submit-label="reasonAction.submitLabel"
        :path="reasonAction.path"
        :body="reasonAction.body"
        :field="reasonAction.field"
        :amount="reasonAction.amount"
        :amount-field="reasonAction.amountField"
        :expected-version="reasonAction.expectedVersion"
        @saved="refresh"
      />
    </template>
  </HuvelaRegion>
</template>
