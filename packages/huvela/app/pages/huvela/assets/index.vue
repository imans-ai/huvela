<script setup lang="ts">
/**
 * The Custodian queue (`/huvela/assets`): items to provide (reserve, deliver or waive each line),
 * returns due and overdue loans (record the return), terms still waiting, requests, and open
 * occurrences (resolve, refer a charge). Each line shows the holder's journey card only. A line can
 * be claimed. Overdue is computed when read.
 */
import { computed, ref } from 'vue';
import { EquipmentActionForm, type EquipmentAction, type EquipmentActionTarget, HolderLine, useAssetQueue, useEquipmentCommands } from '../../../areas/assets';
import { useOpenVersion } from '../../../kernel/documents';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.assets.nav.queue' }],
  permission: 'huvela.assets.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.assets.manage'));
const canRefer = computed(() => session.can('huvela.assets.charge_refer'));
const mine = ref(false);
const queue = useAssetQueue(() => ({ mine: mine.value }));
const commands = useEquipmentCommands();
const printTerm = useOpenVersion();

const formOpen = ref(false);
const action = ref<EquipmentAction>('deliver');
const target = ref<EquipmentActionTarget>({});
function act(next: EquipmentAction, on: EquipmentActionTarget) {
  action.value = next;
  target.value = on;
  formOpen.value = true;
}
async function claimProvision(id: string) {
  if (await commands.claimProvision.run({ provisionId: id })) await queue.refresh();
}
async function claimReturn(id: string) {
  if (await commands.claimReturn.run({ returnDueId: id })) await queue.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-assets"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-list-checks"
        :title="t('huvela.assets.nav.queue')"
        :description="t('huvela.assets.equipment.queue.description')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <USwitch
            v-model="mine"
            :label="t('huvela.assets.equipment.queue.mine')"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="queue"
      :empty="{ icon: 'i-lucide-list-checks', title: t('huvela.assets.equipment.queue.empty_title'), description: t('huvela.assets.equipment.queue.empty_description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-8">
          <div class="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
            <ImansStatCard
              icon="i-lucide-package-plus"
              :label="t('huvela.assets.equipment.queue.stat_provide')"
              :value="data.provide.length"
            />
            <ImansStatCard
              icon="i-lucide-undo-2"
              :label="t('huvela.assets.equipment.queue.stat_returns')"
              :value="data.returns.length + data.overdue.length"
            />
            <ImansStatCard
              icon="i-lucide-file-signature"
              :label="t('huvela.assets.equipment.queue.stat_terms')"
              :value="data.terms.length"
            />
            <ImansStatCard
              icon="i-lucide-triangle-alert"
              :label="t('huvela.assets.equipment.queue.stat_occurrences')"
              :value="data.occurrences.length"
            />
          </div>
          <section
            v-if="data.provide.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader :title="t('huvela.assets.equipment.queue.provide', data.provide.length)" />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="line in data.provide"
                :key="line.id"
                class="flex min-h-16 flex-col gap-2 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
              >
                <div class="flex flex-col gap-1">
                  <HolderLine :holder="line.holder" />
                  <span class="text-sm">{{ t('huvela.assets.equipment.queue.provide_line', { item: line.assetTypeName, quantity: line.quantity }) }}</span>
                  <span
                    v-if="line.assetTag"
                    class="text-sm text-muted"
                  >{{ t('huvela.assets.equipment.queue.reserved', { tag: line.assetTag, until: line.reservedUntil ? format.date(line.reservedUntil) : '' }) }}</span>
                </div>
                <div
                  v-if="canManage"
                  class="flex flex-wrap gap-2"
                >
                  <UButton
                    color="neutral"
                    variant="outline"
                    :label="t('huvela.assets.equipment.actions.reserve_title')"
                    @click="act('reserve', { provisionId: line.id, assetTypeId: line.assetTypeId, assetId: line.assetId })"
                  />
                  <UButton
                    :label="t('huvela.assets.equipment.actions.deliver_title')"
                    @click="act('deliver', { provisionId: line.id, relationshipId: line.relationshipId, assetTypeId: line.assetTypeId, assetId: line.assetId, quantity: line.quantity })"
                  />
                  <UButton
                    color="neutral"
                    variant="ghost"
                    :label="t('huvela.assets.equipment.actions.waive_title')"
                    @click="act('waive', { provisionId: line.id })"
                  />
                  <UButton
                    v-if="!line.claimedBy"
                    color="neutral"
                    variant="ghost"
                    :label="t('huvela.assets.equipment.queue.claim')"
                    @click="claimProvision(line.id)"
                  />
                </div>
              </li>
            </ul>
          </section>
          <section
            v-if="data.returns.length + data.overdue.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader :title="t('huvela.assets.equipment.queue.returns', data.returns.length + data.overdue.length)" />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="line in data.returns"
                :key="line.id"
                class="flex min-h-16 flex-col gap-2 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
              >
                <div class="flex flex-col gap-1">
                  <HolderLine :holder="line.holder" />
                  <span class="text-sm">{{ [line.assetTypeName, line.tag].filter(Boolean).join(' · ') }}</span>
                  <span class="text-sm text-muted">{{ line.overdueDays ? t('huvela.assets.equipment.custody.overdue', { days: line.overdueDays }, line.overdueDays) : t('huvela.assets.equipment.queue.due_on', { date: format.date(line.dueOn) }) }}</span>
                  <span
                    v-if="line.state === 'dispatched'"
                    class="text-sm text-muted"
                  >{{ t('huvela.assets.equipment.queue.dispatched', { tracking: line.trackingReference ?? '' }) }}</span>
                </div>
                <div
                  v-if="canManage"
                  class="flex flex-wrap gap-2"
                >
                  <UButton
                    :label="t('huvela.assets.equipment.actions.return_title')"
                    @click="act('return', { custodyId: line.custodyId })"
                  />
                  <UButton
                    v-if="!line.claimedBy"
                    color="neutral"
                    variant="ghost"
                    :label="t('huvela.assets.equipment.queue.claim')"
                    @click="claimReturn(line.id)"
                  />
                </div>
              </li>
              <li
                v-for="custody in data.overdue"
                :key="custody.id"
                class="flex min-h-16 flex-col gap-2 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
              >
                <div class="flex flex-col gap-1">
                  <span class="text-sm">{{ [custody.assetTypeName, custody.tag].filter(Boolean).join(' · ') }}</span>
                  <span class="text-sm text-warning">{{ t('huvela.assets.equipment.custody.overdue', { days: custody.overdueDays ?? 0 }, custody.overdueDays ?? 0) }}</span>
                </div>
                <UButton
                  v-if="canManage"
                  :label="t('huvela.assets.equipment.actions.return_title')"
                  @click="act('return', { custodyId: custody.id, quantity: custody.quantity })"
                />
              </li>
            </ul>
          </section>
          <section
            v-if="data.terms.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader :title="t('huvela.assets.equipment.queue.terms', data.terms.length)" />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="line in data.terms"
                :key="line.deliveryId"
                class="flex min-h-16 flex-col gap-1 py-3"
              >
                <HolderLine :holder="line.holder" />
                <span class="text-sm text-muted">{{ t('huvela.assets.equipment.custody.delivered_on', { date: format.instant(line.deliveredAt) }) }}</span>
                <div class="flex flex-wrap gap-2">
                  <UButton
                    variant="outline"
                    icon="i-lucide-printer"
                    :label="t('huvela.assets.equipment.actions.print_term')"
                    :loading="printTerm.pending === line.termVersionId"
                    @click="printTerm.open(line.termVersionId)"
                  />
                  <UButton
                    v-if="canManage"
                    variant="outline"
                    icon="i-lucide-scan-line"
                    :label="t('huvela.assets.equipment.actions.signed_term_title')"
                    @click="act('signed_term', { deliveryId: line.deliveryId, version: line.version })"
                  />
                </div>
              </li>
            </ul>
            <p
              v-if="printTerm.failure"
              class="text-sm text-error"
              role="alert"
            >
              {{ t(printTerm.failure.i18nKey, printTerm.failure.params) }}
            </p>
          </section>
          <section
            v-if="data.requests.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader :title="t('huvela.assets.equipment.queue.requests', data.requests.length)" />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="line in data.requests"
                :key="line.id"
                class="flex min-h-16 flex-col gap-1 py-3"
              >
                <HolderLine :holder="line.holder" />
                <span class="text-sm">{{ t('huvela.assets.equipment.queue.provide_line', { item: line.assetTypeName, quantity: line.quantity }) }}</span>
                <span class="text-sm text-muted">{{ line.awaitingApproval ? t('huvela.assets.equipment.queue.awaiting_approval') : line.justification }}</span>
              </li>
            </ul>
          </section>
          <section
            v-if="data.occurrences.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader :title="t('huvela.assets.equipment.queue.occurrences', data.occurrences.length)" />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="line in data.occurrences"
                :key="line.id"
                class="flex min-h-16 flex-col gap-2 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
              >
                <div class="flex flex-col gap-1">
                  <HolderLine :holder="line.holder" />
                  <span class="text-sm">{{ t(`huvela.assets.equipment.occurrence_kinds.${line.kind}`) }} · {{ [line.assetTypeName, line.tag].filter(Boolean).join(' · ') }}</span>
                  <span class="text-sm text-muted">{{ line.kind === 'not_returned' ? t('huvela.assets.equipment.queue.not_returned_note') : line.description }}</span>
                </div>
                <div class="flex flex-wrap gap-2">
                  <UButton
                    v-if="canManage"
                    :label="t('huvela.assets.equipment.actions.resolve_title')"
                    @click="act('resolve', { occurrenceId: line.id, version: line.version })"
                  />
                  <UButton
                    v-if="canRefer"
                    color="neutral"
                    variant="outline"
                    :label="t('huvela.assets.equipment.actions.charge_title')"
                    @click="act('charge', { occurrenceId: line.id })"
                  />
                </div>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </HuvelaRegion>
    <EquipmentActionForm
      v-model:open="formOpen"
      :action="action"
      :target="target"
      @saved="queue.refresh()"
    />
  </ImansPage>
</template>
