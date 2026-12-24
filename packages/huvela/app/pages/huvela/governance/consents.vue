<script setup lang="ts">
/**
 * Governance → Consents: consent recorded for optional processing only, each proved by an
 * Acceptance the person gave; withdrawn at the person's word, with the reason they gave. The list
 * grammar: search by Person or purpose, filters for state (given by default), purpose and the day
 * given in a slideover, all in the URL. A row opens the consent in a detail slideover; its menu
 * also withdraws it, through a slideover that names the Person and asks the reason.
 */
import {
  CONSENT_DEFAULTS, CONSENT_FILTERS, CONSENT_STATES, ConsentForm, type ConsentRow, ReasonForm, codeItems, purposeText, useConsents,
} from '../../../areas/governance';
import { HuvelaRegion, HuvelaTable, useHuvelaCommand, useHuvelaListState } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'governance',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.governance', to: '/huvela/governance' }, { labelKey: 'huvela.governance.nav.consents' }],
  permission: 'huvela.governance.view',
});

const { t, locale } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.requests.manage'));
const list = useHuvelaListState({ filters: CONSENT_FILTERS, defaults: CONSENT_DEFAULTS });
const consents = useConsents(list);
const formOpen = ref(false);
const filtersOpen = ref(false);
const withdrawOpen = ref(false);
const target = ref<ConsentRow | null>(null);
const detail = ref<ConsentRow | null>(null);
const detailOpen = ref(false);
const today = new Date();
const withdrawing = useHuvelaCommand<{ reason: string | null }, ConsentRow>('POST', () => `/api/huvela/ui/governance/consents/${target.value?.id ?? ''}/withdraw`);

const columns = computed(() => [
  { accessorKey: 'personName', header: t('huvela.governance.fields.person') },
  { accessorKey: 'purpose', header: t('huvela.governance.fields.purpose') },
  { accessorKey: 'givenAt', header: t('huvela.governance.consents.columns.given_at') },
  { accessorKey: 'state', header: t('huvela.governance.fields.state') },
  { id: 'actions', header: '' },
]);

const purposeOf = (row: ConsentRow) => purposeText(row.purposeLabel, key => t(key), locale.value);
const personOf = (row: ConsentRow) => row.personName ?? t('huvela.governance.unknown_person');
const stateItems = computed(() => codeItems(CONSENT_STATES, code => t(`huvela.governance.consent_states.${code}`)));
const purposeItems = computed(() => (consents.data?.purposes ?? []).map(purpose => ({ value: purpose.code, label: purposeText(purpose.label, key => t(key), locale.value) })));

function open(row: ConsentRow): void {
  detail.value = row;
  detailOpen.value = true;
}

function rowActions(row: ConsentRow) {
  const main = [{ label: t('huvela.governance.list.details'), icon: 'i-lucide-panel-right-open', onSelect: () => open(row) }];
  if (!canManage.value || row.state !== 'given') return [main];
  return [main, [{ label: t('huvela.governance.consents.withdraw.action'), icon: 'i-lucide-undo-2', color: 'error' as const, onSelect: () => startWithdrawal(row) }]];
}

function startWithdrawal(row: ConsentRow) {
  target.value = row;
  withdrawOpen.value = true;
}

function withdrawDetail(): void {
  if (detail.value) startWithdrawal(detail.value);
}

async function withdraw(reason: string): Promise<string | null> {
  const row = target.value;
  if (!row) return null;
  const done = await withdrawing.run({ reason: reason || null }, { expectedVersion: row.version });
  if (!done) return withdrawing.message ?? '';
  toast.add({ title: t('huvela.governance.consents.withdraw.done'), color: 'success', icon: 'i-lucide-check' });
  detailOpen.value = false;
  await consents.refresh();
  return null;
}

const empty = computed(() => ({
  icon: 'i-lucide-badge-check',
  title: t('huvela.governance.consents.empty.title'),
  description: t('huvela.governance.consents.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-governance-consents"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-badge-check"
        :title="t('huvela.governance.nav.consents')"
        :description="t('huvela.governance.consents.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.governance.consents.search')"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      >
        <template
          v-if="canManage"
          #actions
        >
          <UButton
            :label="t('huvela.governance.consents.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="formOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="consents"
      :empty="empty"
    >
      <template #default="{ data }">
        <ImansNoResults
          v-if="data.items.length === 0"
          :action-label="t('huvela.governance.list.clear_filters')"
          @clear-filters="list.clear()"
        />
        <HuvelaTable
          v-else
          :data="data.items"
          :caption="t('huvela.governance.nav.consents')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.governance.nav.consents')"
              :on-select="(_event: Event, row: { original: ConsentRow }) => open(row.original)"
            >
              <template #personName-cell="{ row }">
                <button
                  type="button"
                  class="rounded-md text-start font-medium text-highlighted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  :aria-label="t('huvela.governance.consents.open_named', { name: personOf(row.original), purpose: purposeOf(row.original) })"
                  @click.stop="open(row.original)"
                >
                  {{ personOf(row.original) }}
                </button>
              </template>
              <template #purpose-cell="{ row }">
                {{ purposeOf(row.original) }}
              </template>
              <template #givenAt-cell="{ row }">
                {{ format.instant(row.original.givenAt) }}
              </template>
              <template #state-cell="{ row }">
                <div class="flex flex-col">
                  <UBadge
                    class="self-start"
                    :label="t(`huvela.governance.consent_states.${row.original.state}`)"
                    :color="row.original.state === 'given' ? 'success' : 'neutral'"
                    variant="subtle"
                  />
                  <span
                    v-if="row.original.withdrawnAt"
                    class="text-sm text-muted"
                  >{{ format.instant(row.original.withdrawnAt) }}</span>
                </div>
              </template>
              <template #actions-cell="{ row }">
                <div
                  class="flex justify-end"
                  @click.stop
                >
                  <UDropdownMenu
                    :items="rowActions(row.original)"
                    :content="{ align: 'end' }"
                  >
                    <ImansIconButton
                      icon="i-lucide-ellipsis-vertical"
                      :label="t('huvela.governance.consents.menu', { name: personOf(row.original) })"
                      variant="ghost"
                    />
                  </UDropdownMenu>
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex items-start justify-between gap-2">
              <button
                type="button"
                class="flex min-h-16 min-w-0 flex-col gap-1 rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                :aria-label="t('huvela.governance.consents.open_named', { name: personOf(row), purpose: purposeOf(row) })"
                @click="open(row)"
              >
                <span class="font-medium text-highlighted">{{ personOf(row) }}</span>
                <span class="text-sm">{{ purposeOf(row) }}</span>
                <span class="text-sm text-muted">{{ t(`huvela.governance.consent_states.${row.state}`) }} · {{ format.instant(row.givenAt) }}</span>
              </button>
              <UDropdownMenu
                :items="rowActions(row)"
                :content="{ align: 'end' }"
              >
                <ImansIconButton
                  icon="i-lucide-ellipsis-vertical"
                  :label="t('huvela.governance.consents.menu', { name: personOf(row) })"
                  variant="ghost"
                />
              </UDropdownMenu>
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <template #footer>
      <ImansListFooter
        v-if="consents.data && consents.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="consents.data.total"
        :page-size-options="[...list.pageSizes]"
      />
    </template>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.governance.list.filters_title')"
    >
      <template #default="{ draft }">
        <UFormField :label="t('huvela.governance.fields.state')">
          <ImansMultiSelect
            v-model="draft.state"
            :items="stateItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.fields.purpose')">
          <ImansMultiSelect
            v-model="draft.purpose"
            :items="purposeItems"
            :loading="consents.status === 'loading'"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.consents.columns.given_at')">
          <ImansDateRangePicker
            v-model="draft.period"
            clearable
            :max-date="today"
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
    <USlideover
      v-model:open="detailOpen"
      :title="detail ? personOf(detail) : ''"
      :description="detail ? purposeOf(detail) : undefined"
    >
      <template #body>
        <dl
          v-if="detail"
          class="flex flex-col gap-4"
        >
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.fields.state') }}
            </dt>
            <dd>{{ t(`huvela.governance.consent_states.${detail.state}`) }}</dd>
          </div>
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.consents.columns.given_at') }}
            </dt>
            <dd>{{ format.instant(detail.givenAt) }}</dd>
            <dd
              v-if="detail.givenBy === 'guardian'"
              class="text-sm text-muted"
            >
              {{ t('huvela.governance.consents.detail.by_guardian', { name: detail.guardianName ?? '—' }) }}
            </dd>
          </div>
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.consents.detail.means') }}
            </dt>
            <dd>{{ t(`huvela.governance.consents.means.${detail.means}`) }}</dd>
          </div>
          <div v-if="detail.expiresOn">
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.consents.detail.expires_on') }}
            </dt>
            <dd>{{ format.date(detail.expiresOn) }}</dd>
          </div>
          <div v-if="detail.withdrawnAt">
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.consents.detail.withdrawn_at') }}
            </dt>
            <dd>{{ format.instant(detail.withdrawnAt) }}</dd>
            <dd class="text-sm text-muted">
              {{ detail.withdrawalReason ?? '—' }}
            </dd>
          </div>
        </dl>
      </template>
      <template
        v-if="detail && canManage && detail.state === 'given'"
        #footer
      >
        <UButton
          :label="t('huvela.governance.consents.withdraw.action')"
          color="neutral"
          variant="outline"
          @click="withdrawDetail()"
        />
      </template>
    </USlideover>
    <ConsentForm
      v-model:open="formOpen"
      @saved="consents.refresh()"
    />
    <ReasonForm
      v-model:open="withdrawOpen"
      :title="t('huvela.governance.consents.withdraw.title', { name: target?.personName ?? '' })"
      :intro="t('huvela.governance.consents.withdraw.intro')"
      :submit-label="t('huvela.governance.consents.withdraw.submit')"
      :action="withdraw"
    />
  </ImansPage>
</template>
