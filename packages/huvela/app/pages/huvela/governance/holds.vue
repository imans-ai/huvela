<script setup lang="ts">
/**
 * Governance → Legal Holds (ADR 0011): the instructions that stop disposal while a dispute or an
 * inspection lasts, those in force first; placing one and lifting it, each with a reason. A hold is
 * never edited or deleted. The list grammar: search by Person, Legal Entity, reason or who placed
 * it, filters for state (in force by default), Legal Entity and the day placed in a slideover, all
 * in the URL. A row opens the hold in a detail slideover; its menu also lifts it, through a
 * slideover that names what it covers and asks the reason.
 */
import { HOLD_DEFAULTS, HOLD_FILTERS, HOLD_STATES, HoldForm, type HoldRow, ReasonForm, codeItems, useHolds, useRegistry } from '../../../areas/governance';
import { HuvelaRegion, HuvelaTable, useHuvelaCommand, useHuvelaListState } from '../../../kernel/screens';
import { useLegalEntities } from '../../../kernel/structure';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'governance',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.governance', to: '/huvela/governance' }, { labelKey: 'huvela.governance.nav.holds' }],
  permission: 'huvela.privacy.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.holds.manage'));
const list = useHuvelaListState({ filters: HOLD_FILTERS, defaults: HOLD_DEFAULTS });
const holds = useHolds(list);
const registry = useRegistry();
const entities = useLegalEntities(true);
const formOpen = ref(false);
const filtersOpen = ref(false);
const liftOpen = ref(false);
const target = ref<HoldRow | null>(null);
const detail = ref<HoldRow | null>(null);
const detailOpen = ref(false);
const today = new Date();
const lifting = useHuvelaCommand<{ reason: string }, HoldRow>('POST', () => `/api/huvela/ui/governance/holds/${target.value?.id ?? ''}/lift`);

const activities = computed(() => (registry.data?.activities ?? []).map(activity => ({ value: activity.activity, label: t(activity.purposeKey) })));
const activityLabel = (code: string) => activities.value.find(item => item.value === code)?.label ?? code;
const stateItems = computed(() => codeItems(HOLD_STATES, code => t(`huvela.governance.holds.${code}`)));
const entityItems = computed(() => (entities.data ?? []).map(entity => ({ value: entity.id, label: entity.displayName })));

const columns = computed(() => [
  { id: 'scope', header: t('huvela.governance.holds.columns.scope') },
  { accessorKey: 'reason', header: t('huvela.governance.fields.reason') },
  { accessorKey: 'placedAt', header: t('huvela.governance.holds.columns.placed') },
  { id: 'state', header: t('huvela.governance.fields.state') },
  { id: 'actions', header: '' },
]);

function scopeOf(row: HoldRow): string {
  const parts = [
    row.personId ? row.personName ?? t('huvela.governance.unknown_person') : null,
    row.legalEntityId ? row.legalEntityName ?? row.legalEntityId : null,
    row.activity ? activityLabel(row.activity) : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(' · ') : t('huvela.governance.holds.everything');
}

function open(row: HoldRow): void {
  detail.value = row;
  detailOpen.value = true;
}

function rowActions(row: HoldRow) {
  const main = [{ label: t('huvela.governance.list.details'), icon: 'i-lucide-panel-right-open', onSelect: () => open(row) }];
  if (!canManage.value || !row.inForce) return [main];
  return [main, [{ label: t('huvela.governance.holds.lift.action'), icon: 'i-lucide-lock-open', color: 'error' as const, onSelect: () => startLift(row) }]];
}

function startLift(row: HoldRow) {
  target.value = row;
  liftOpen.value = true;
}

function liftDetail(): void {
  if (detail.value) startLift(detail.value);
}

async function lift(reason: string): Promise<string | null> {
  const row = target.value;
  if (!row) return null;
  const done = await lifting.run({ reason }, { expectedVersion: row.version });
  if (!done) return lifting.message ?? '';
  toast.add({ title: t('huvela.governance.holds.lift.done'), color: 'success', icon: 'i-lucide-check' });
  detailOpen.value = false;
  await holds.refresh();
  return null;
}

const empty = computed(() => ({
  icon: 'i-lucide-lock',
  title: t('huvela.governance.holds.empty.title'),
  description: t('huvela.governance.holds.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-governance-holds"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-lock"
        :title="t('huvela.governance.nav.holds')"
        :description="t('huvela.governance.holds.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.governance.holds.search')"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      >
        <template
          v-if="canManage"
          #actions
        >
          <UButton
            :label="t('huvela.governance.holds.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="formOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="holds"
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
          :caption="t('huvela.governance.nav.holds')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.governance.nav.holds')"
              :on-select="(_event: Event, row: { original: HoldRow }) => open(row.original)"
            >
              <template #scope-cell="{ row }">
                <button
                  type="button"
                  class="rounded-md text-start font-medium text-highlighted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  :aria-label="t('huvela.governance.holds.open_named', { scope: scopeOf(row.original) })"
                  @click.stop="open(row.original)"
                >
                  {{ scopeOf(row.original) }}
                </button>
              </template>
              <template #placedAt-cell="{ row }">
                <div class="flex flex-col">
                  <span>{{ format.instant(row.original.placedAt) }}</span>
                  <span class="text-sm text-muted">{{ row.original.placedByName ?? '—' }}</span>
                </div>
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  :label="t(row.original.inForce ? 'huvela.governance.holds.in_force' : 'huvela.governance.holds.lifted')"
                  :color="row.original.inForce ? 'warning' : 'neutral'"
                  variant="subtle"
                />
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
                      :label="t('huvela.governance.holds.menu', { scope: scopeOf(row.original) })"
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
                :aria-label="t('huvela.governance.holds.open_named', { scope: scopeOf(row) })"
                @click="open(row)"
              >
                <span class="font-medium text-highlighted">{{ scopeOf(row) }}</span>
                <span class="text-sm">{{ row.reason }}</span>
                <span class="text-sm text-muted">{{ t(row.inForce ? 'huvela.governance.holds.in_force' : 'huvela.governance.holds.lifted') }} · {{ format.instant(row.placedAt) }}</span>
              </button>
              <UDropdownMenu
                :items="rowActions(row)"
                :content="{ align: 'end' }"
              >
                <ImansIconButton
                  icon="i-lucide-ellipsis-vertical"
                  :label="t('huvela.governance.holds.menu', { scope: scopeOf(row) })"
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
        v-if="holds.data && holds.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="holds.data.total"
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
        <UFormField :label="t('huvela.governance.holds.filters.legal_entity')">
          <ImansMultiSelect
            v-model="draft.legalEntityId"
            :items="entityItems"
            :loading="entities.status === 'loading'"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.holds.columns.placed')">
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
      :title="detail ? scopeOf(detail) : ''"
      :description="detail ? t(detail.inForce ? 'huvela.governance.holds.in_force' : 'huvela.governance.holds.lifted') : undefined"
    >
      <template #body>
        <dl
          v-if="detail"
          class="flex flex-col gap-4"
        >
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.fields.reason') }}
            </dt>
            <dd class="break-words">
              {{ detail.reason }}
            </dd>
          </div>
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.holds.columns.placed') }}
            </dt>
            <dd>{{ format.instant(detail.placedAt) }}</dd>
            <dd class="text-sm text-muted">
              {{ detail.placedByName ?? '—' }}
            </dd>
          </div>
          <div v-if="detail.liftedAt">
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.holds.lifted') }}
            </dt>
            <dd>{{ format.instant(detail.liftedAt) }}</dd>
            <dd class="text-sm text-muted break-words">
              {{ detail.liftReason ?? '—' }}
            </dd>
          </div>
        </dl>
      </template>
      <template
        v-if="detail && canManage && detail.inForce"
        #footer
      >
        <UButton
          :label="t('huvela.governance.holds.lift.action')"
          color="neutral"
          variant="outline"
          @click="liftDetail()"
        />
      </template>
    </USlideover>
    <HoldForm
      v-model:open="formOpen"
      :activities="activities"
      @saved="holds.refresh()"
    />
    <ReasonForm
      v-model:open="liftOpen"
      :title="t('huvela.governance.holds.lift.title_named', { scope: target ? scopeOf(target) : '' })"
      :intro="t('huvela.governance.holds.lift.intro')"
      :submit-label="t('huvela.governance.holds.lift.submit')"
      required
      :action="lift"
    />
  </ImansPage>
</template>
