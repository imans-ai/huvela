<script setup lang="ts">
/**
 * For me › My equipment (`/huvela/me/equipment`): what I hold, the terms to accept, returns due
 * with where, by when and how to ship, what I returned, my requests and occurrences. Phone-first:
 * large rows, no tables. A user linked to no Person is told so. A former worker still sees returns
 * due and receipts (ADR 0081) and asks for nothing. Work Access and the Access Reviews join this
 * page with the `work-access` group.
 */
import { computed, ref } from 'vue';
import { AccessActionForm, EquipmentActionForm, type EquipmentAction, type EquipmentActionTarget, WorkAccessList, useMyEquipment, useMyWorkAccess } from '../../../areas/assets';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.assets.nav.my_equipment' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const format = useTimeFormat();
const mine = useMyEquipment();
const access = useMyWorkAccess();
const accessOpen = ref(false);
const formOpen = ref(false);
const action = ref<EquipmentAction>('request');
const target = ref<EquipmentActionTarget>({});
const relationshipIds = computed(() => (mine.data?.relationships ?? []).map(item => item.relationshipId));

function act(next: EquipmentAction, on: EquipmentActionTarget) {
  action.value = next;
  target.value = on;
  formOpen.value = true;
}
function ask() {
  act('request', { relationshipIds: relationshipIds.value, requestable: mine.data?.requestable ?? [] });
}
function report() {
  act('occurrence', { custodies: (mine.data?.holding ?? []).map(row => ({ id: row.id, label: [row.assetTypeName, row.tag].filter(Boolean).join(' · ') })) });
}
async function refresh() {
  await mine.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-equipment"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-laptop"
        :title="t('huvela.assets.nav.my_equipment')"
        :description="t('huvela.assets.equipment.mine.description')"
      />
    </template>
    <HuvelaRegion :query="mine">
      <template #default="{ data }">
        <div class="flex flex-col gap-8">
          <HuvelaNothingForYou
            v-if="!data.linked"
            :title="t('huvela.assets.equipment.mine.unlinked_title')"
            :description="t('huvela.assets.equipment.mine.unlinked_description')"
          />
          <template v-else>
            <div class="flex flex-wrap gap-2">
              <UButton
                v-if="data.mayRequest && data.requestable.length > 0"
                icon="i-lucide-plus"
                :label="t('huvela.assets.equipment.actions.request_title')"
                @click="ask()"
              />
              <UButton
                v-if="data.mayRequest && relationshipIds.length > 0"
                color="neutral"
                variant="outline"
                :label="t('huvela.assets.work_access.actions.request_title')"
                @click="accessOpen = true"
              />
              <UButton
                v-if="data.holding.length > 0"
                icon="i-lucide-triangle-alert"
                color="neutral"
                variant="outline"
                :label="t('huvela.assets.equipment.actions.occurrence_title')"
                @click="report()"
              />
            </div>
            <section class="flex flex-col gap-2">
              <ImansSectionHeader :title="t('huvela.assets.equipment.mine.holding')" />
              <p
                v-if="data.holding.length === 0"
                class="text-sm text-muted"
              >
                {{ t('huvela.assets.equipment.mine.holding_empty') }}
              </p>
              <ul class="flex flex-col divide-y divide-default">
                <li
                  v-for="row in data.holding"
                  :key="row.id"
                  class="flex min-h-16 flex-col gap-1 py-3"
                >
                  <span class="font-medium text-highlighted">{{ [row.assetTypeName, row.tag].filter(Boolean).join(' · ') }}<template v-if="row.quantity > 1"> × {{ row.quantity }}</template></span>
                  <span class="text-sm text-muted">{{ t('huvela.assets.equipment.custody.delivered_on', { date: format.instant(row.deliveredAt) }) }}</span>
                  <span
                    v-if="row.term.state === 'pending'"
                    class="text-sm text-warning"
                  >{{ t('huvela.assets.equipment.mine.term_to_accept') }}</span>
                  <template v-if="row.returnDue">
                    <span class="text-sm text-warning">{{ t('huvela.assets.equipment.mine.return_by', { date: format.date(row.returnDue.dueOn) }) }}</span>
                    <span
                      v-if="row.returnDue.state === 'dispatched'"
                      class="text-sm text-muted"
                    >{{ t('huvela.assets.equipment.queue.dispatched', { tracking: row.returnDue.trackingReference ?? '' }) }}</span>
                    <UButton
                      v-else
                      class="self-start"
                      color="neutral"
                      variant="outline"
                      :label="t('huvela.assets.equipment.actions.dispatch_title')"
                      @click="act('dispatch', { returnDueId: row.returnDue.id, version: row.returnDue.version })"
                    />
                  </template>
                </li>
              </ul>
              <p
                v-if="data.shippingInstructions && data.holding.some((row) => row.returnDue)"
                class="text-sm"
              >
                {{ data.shippingInstructions }}
              </p>
            </section>
            <section class="flex flex-col gap-2">
              <ImansSectionHeader :title="t('huvela.assets.nav.work_access')" />
              <HuvelaRegion :query="access">
                <template #default="{ data: rows }">
                  <WorkAccessList :rows="rows" />
                </template>
              </HuvelaRegion>
            </section>
            <section
              v-if="data.requests.length > 0"
              class="flex flex-col gap-2"
            >
              <ImansSectionHeader :title="t('huvela.assets.equipment.mine.requests')" />
              <ul class="flex flex-col divide-y divide-default">
                <li
                  v-for="request in data.requests"
                  :key="request.id"
                  class="flex min-h-16 items-center justify-between gap-2 py-3"
                >
                  <span>{{ request.assetTypeName }}<template v-if="request.quantity > 1"> × {{ request.quantity }}</template></span>
                  <UBadge
                    variant="subtle"
                    :label="t(`huvela.assets.equipment.request_states.${request.state}`)"
                  />
                </li>
              </ul>
            </section>
            <section
              v-if="data.returned.length > 0"
              class="flex flex-col gap-2"
            >
              <ImansSectionHeader :title="t('huvela.assets.equipment.mine.returned')" />
              <ul class="flex flex-col divide-y divide-default">
                <li
                  v-for="item in data.returned"
                  :key="item.id"
                  class="flex min-h-16 flex-col gap-1 py-3"
                >
                  <span>{{ [item.assetTypeName, item.tag].filter(Boolean).join(' · ') }}</span>
                  <span class="text-sm text-muted">{{ t(`huvela.assets.equipment.return_reasons.${item.reason}`) }} · {{ format.instant(item.receivedAt) }}</span>
                  <span
                    v-if="item.receiptDocumentId"
                    class="text-sm text-muted"
                  >{{ t('huvela.assets.equipment.mine.receipt_in_documents') }}</span>
                </li>
              </ul>
            </section>
            <section
              v-if="data.occurrences.length > 0"
              class="flex flex-col gap-2"
            >
              <ImansSectionHeader :title="t('huvela.assets.equipment.mine.occurrences')" />
              <ul class="flex flex-col divide-y divide-default">
                <li
                  v-for="occurrence in data.occurrences"
                  :key="occurrence.id"
                  class="flex min-h-16 flex-col gap-1 py-3"
                >
                  <span>{{ t(`huvela.assets.equipment.occurrence_kinds.${occurrence.kind}`) }} · {{ occurrence.assetTypeName }}</span>
                  <span class="text-sm text-muted">{{ occurrence.outcome ? t(`huvela.assets.equipment.outcomes.${occurrence.outcome}`) : t('huvela.assets.equipment.mine.occurrence_open') }}</span>
                </li>
              </ul>
            </section>
          </template>
        </div>
      </template>
    </HuvelaRegion>
    <EquipmentActionForm
      v-model:open="formOpen"
      :action="action"
      :target="target"
      @saved="refresh()"
    />
    <AccessActionForm
      v-if="accessOpen"
      v-model:open="accessOpen"
      action="request"
      :target="{ relationshipIds }"
      @saved="access.refresh()"
    />
  </ImansPage>
</template>
