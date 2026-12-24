<script setup lang="ts">
/**
 * Time off › Adjustments (`/huvela/time-off/adjustments`): HR picks a person, sees their lots with
 * the server's figures, and asks for a signed adjustment of a lot (posted only when another leave
 * administrator approves it) or restores the days returned to an expired lot into a new lot. Below,
 * every adjustment and restoration asked, with its state; a pending one can be withdrawn. The page
 * never edits a balance itself: each change goes through its route. On a phone the person, the lots
 * and the list stack in one column, and the list is one block per adjustment.
 */
import { computed, ref } from 'vue';
import { PersonPicker } from '../../../areas/people';
import { AdjustableLots, AdjustmentForm, type AdjustmentState, type AdjustmentView, type LotView, useAdjustments, useWithdrawAdjustment } from '../../../areas/time-off';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.time_off.nav.time_off', to: '/huvela/time-off' }, { labelKey: 'huvela.time_off_changes.adjustments.title' }],
  permission: 'huvela.time_off.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const KEY = 'huvela.time_off_changes.adjustments';

const personId = ref<string | null>(null);
const relationshipId = ref<string | null>(null);
const lots = ref<{ refresh: () => Promise<void> } | null>(null);

function onPick(item: { readonly relationshipId: string } | null) {
  relationshipId.value = item?.relationshipId ?? null;
}

const state = ref<AdjustmentState | 'all'>('pending');
const list = useAdjustments(() => (state.value === 'all' ? null : state.value));
const stateItems = computed(() => (['pending', 'posted', 'rejected', 'withdrawn', 'all'] as const).map(value => ({ value, label: t(`${KEY}.states.${value}`) })));

interface Chosen {
  readonly lot: LotView;
  readonly typeLabel: string;
  readonly mode: 'adjustment' | 'restoration';
}
const chosen = ref<Chosen | null>(null);
const formOpen = ref(false);
const withdrawing = ref<AdjustmentView | null>(null);
const withdraw = useWithdrawAdjustment(() => withdrawing.value?.id ?? '');

function choose(choice: Chosen) {
  chosen.value = choice;
  formOpen.value = true;
}

async function saved() {
  toast.add({ title: t(chosen.value?.mode === 'restoration' ? `${KEY}.toasts.restored` : `${KEY}.toasts.requested`), color: 'success', icon: 'i-lucide-check' });
  await Promise.all([list.refresh(), lots.value?.refresh()]);
}

async function onWithdraw(row: AdjustmentView) {
  const yes = await confirm({
    title: t(`${KEY}.withdraw.title`),
    description: t(`${KEY}.withdraw.description`),
    confirmLabel: t(`${KEY}.withdraw.confirm`),
    destructive: true,
  });
  if (!yes) return;
  withdrawing.value = row;
  const done = await withdraw.run({}, { expectedVersion: row.version });
  withdrawing.value = null;
  if (!done) {
    toast.add({ title: withdraw.message ?? t('huvela.errors.internal'), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t(`${KEY}.toasts.withdrawn`), color: 'success', icon: 'i-lucide-check' });
  await list.refresh();
}

const columns = computed(() => [
  { accessorKey: 'personName', header: t(`${KEY}.columns.person`) },
  { id: 'what', header: t(`${KEY}.columns.what`) },
  { accessorKey: 'reason', header: t(`${KEY}.columns.reason`) },
  { accessorKey: 'state', header: t(`${KEY}.columns.state`) },
  { id: 'actions', header: t(`${KEY}.columns.actions`) },
]);
const what = (row: AdjustmentView) => t(`${KEY}.kinds.${row.kind}`, {
  quantity: row.quantity ?? '—',
  on: row.effectiveOn ? format.date(row.effectiveOn) : '—',
  until: row.useBy ? format.date(row.useBy) : '—',
});
const stateColor = (value: AdjustmentState) => (value === 'posted' ? 'success' : value === 'pending' ? 'warning' : 'neutral');
const empty = computed(() => ({ icon: 'i-lucide-scale', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }));
</script>

<template>
  <ImansPage
    id="huvela-time-off-adjustments"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-scale"
        :title="t(`${KEY}.title`)"
        :description="t(`${KEY}.intro`)"
      />
    </template>
    <div class="flex flex-col gap-8">
      <section
        class="flex flex-col gap-4"
        :aria-label="t(`${KEY}.lots.title`)"
      >
        <UFormField
          :label="t(`${KEY}.lots.person`)"
          class="w-full @3xl:w-96"
        >
          <PersonPicker
            v-model="personId"
            :label="t(`${KEY}.lots.person`)"
            @select="onPick"
          />
        </UFormField>
        <AdjustableLots
          v-if="relationshipId"
          ref="lots"
          :key="relationshipId"
          :relationship-id="relationshipId"
          @choose="choose"
        />
      </section>

      <section
        class="flex flex-col gap-4"
        :aria-label="t(`${KEY}.list_title`)"
      >
        <ImansToolbar>
          <template #filters>
            <USelect
              v-model="state"
              :items="stateItems"
              :aria-label="t(`${KEY}.filter`)"
              class="w-full @3xl:w-56"
            />
          </template>
        </ImansToolbar>
        <HuvelaRegion
          :query="list"
          :empty="empty"
        >
          <template #default="{ data }">
            <HuvelaTable
              :data="data.items"
              :caption="t(`${KEY}.list_title`)"
            >
              <template #table>
                <UTable
                  :data="[...data.items]"
                  :columns="columns"
                  :caption="t(`${KEY}.list_title`)"
                >
                  <template #personName-cell="{ row }">
                    <span class="font-medium text-highlighted">{{ row.original.personName }}</span>
                  </template>
                  <template #what-cell="{ row }">
                    {{ what(row.original) }}
                  </template>
                  <template #reason-cell="{ row }">
                    <span class="whitespace-normal">{{ row.original.reason ?? '—' }}</span>
                  </template>
                  <template #state-cell="{ row }">
                    <UBadge
                      :label="t(`${KEY}.states.${row.original.state}`)"
                      :color="stateColor(row.original.state)"
                      variant="subtle"
                    />
                  </template>
                  <template #actions-cell="{ row }">
                    <div class="flex justify-end">
                      <UButton
                        v-if="row.original.state === 'pending'"
                        :label="t(`${KEY}.withdraw.action`)"
                        :aria-label="t(`${KEY}.withdraw.named`, { name: row.original.personName })"
                        color="neutral"
                        variant="ghost"
                        :loading="withdraw.pending && withdrawing?.id === row.original.id"
                        @click="onWithdraw(row.original)"
                      />
                    </div>
                  </template>
                </UTable>
              </template>
              <template #card="{ row }">
                <div class="flex flex-col gap-2 py-3">
                  <span class="font-medium text-highlighted">{{ row.personName }}</span>
                  <span class="text-sm text-default">{{ what(row) }}</span>
                  <span class="text-sm text-muted">{{ row.reason ?? '—' }}</span>
                  <UBadge
                    class="self-start"
                    :label="t(`${KEY}.states.${row.state}`)"
                    :color="stateColor(row.state)"
                    variant="subtle"
                  />
                  <UButton
                    v-if="row.state === 'pending'"
                    :label="t(`${KEY}.withdraw.action`)"
                    color="neutral"
                    variant="ghost"
                    class="min-h-16 justify-center"
                    @click="onWithdraw(row)"
                  />
                </div>
              </template>
            </HuvelaTable>
          </template>
        </HuvelaRegion>
      </section>
    </div>
    <AdjustmentForm
      v-if="chosen && relationshipId"
      v-model:open="formOpen"
      :relationship-id="relationshipId"
      :lot="chosen.lot"
      :type-label="chosen.typeLabel"
      :mode="chosen.mode"
      @saved="saved"
    />
  </ImansPage>
</template>
