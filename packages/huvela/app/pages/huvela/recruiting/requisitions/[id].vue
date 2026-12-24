<script setup lang="ts">
/**
 * One Hiring Requisition (`/huvela/recruiting/requisitions/[id]`): its terms, its Slots and what
 * holds them, the amendment waiting for approval with what is material in it, the pay range
 * snapshot beside the budget, its revisions, and the actions the viewer may take. A manager opens
 * it from "Hiring" for what they asked for; a specialist from the list. A replacement whose
 * relationship the viewer may not read shows as "replacement" only.
 */
import { computed, ref } from 'vue';
import {
  type Budget, OpeningForm, type OpeningResult, ReasonForm, RequisitionForm, type RequisitionResult, stateColor, useRequisition, useRequisitionCommands,
} from '../../../../areas/recruiting';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.requisitions', to: '/huvela/recruiting/requisitions' }, { labelKey: 'huvela.recruiting.breadcrumbs.requisition' }],
  permission: 'huvela.recruiting.requisitions_request',
});

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const route = useRoute();
const session = useImansSession();
const id = computed(() => String(route.params.id));
const requisition = useRequisition(id);
const commands = useRequisitionCommands(id);
const editOpen = ref(false);
const amendOpen = ref(false);
const cancelOpen = ref(false);
const freezeOpen = ref(false);
const openingOpen = ref(false);
const canOpen = computed(() => session.can('huvela.recruiting.manage') && requisition.data?.state === 'authorised');
/** The pay range snapshot of the latest revision, shown beside the budget. */
const latestRange = computed(() => requisition.data?.revisions[0]?.range ?? null);

const budgetText = (budget: Budget | null) => {
  if (!budget) return '—';
  const period = t(`huvela.recruiting.requisitions.pay_periods.${budget.payPeriod}`);
  return t('huvela.recruiting.requisitions.detail.budget', { min: budget.min ?? '—', max: budget.max ?? '—', currency: budget.currency, period });
};

async function act(run: () => Promise<RequisitionResult | undefined>, message: () => string | undefined, done: string) {
  const result = await run();
  if (!result) {
    toast.add({ title: message() ?? '', color: 'error' });
    return;
  }
  toast.add({ title: t(done), color: 'success' });
  await requisition.refresh();
}

const version = () => requisition.data?.version ?? 0;
const submit = () => act(() => commands.submit.run({}, { expectedVersion: version() }), () => commands.submit.message, 'huvela.recruiting.requisitions.detail.submitted');
const authorise = () => act(() => commands.authorise.run({}, { expectedVersion: version() }), () => commands.authorise.message, 'huvela.recruiting.requisitions.detail.authorised');
const unfreeze = () => act(() => commands.unfreeze.run({}, { expectedVersion: version() }), () => commands.unfreeze.message, 'huvela.recruiting.requisitions.detail.unfrozen');

async function withReason(command: typeof commands.cancel, reason: string): Promise<string | null> {
  const result = await command.run({ reason }, { expectedVersion: version() });
  if (!result) return command.message ?? '';
  await requisition.refresh();
  return null;
}

async function opened(result: OpeningResult) {
  await navigateTo(`/huvela/recruiting/openings/${result.id}`);
}
</script>

<template>
  <ImansPage
    id="huvela-recruiting-requisition"
    width="wide"
  >
    <HuvelaRegion :query="requisition">
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <ImansPageIntro
            icon="i-lucide-file-plus"
            :title="`${data.number} · ${data.title}`"
            :description="data.justification ?? ''"
          />
          <div class="flex flex-wrap gap-2">
            <UBadge
              :color="stateColor(data.state)"
              variant="subtle"
              :label="t(`huvela.recruiting.requisitions.states.${data.state}`)"
            />
            <UBadge
              v-if="data.frozen"
              color="warning"
              variant="outline"
              :label="t('huvela.recruiting.requisitions.frozen')"
            />
            <UBadge
              v-if="data.standing"
              color="neutral"
              variant="outline"
              :label="t('huvela.recruiting.requisitions.standing')"
            />
          </div>
          <UAlert
            v-if="data.state === 'pending_approval' && data.approvalRequired"
            icon="i-lucide-inbox"
            color="info"
            variant="subtle"
            :title="t('huvela.recruiting.requisitions.detail.waiting_title')"
            :description="t('huvela.recruiting.requisitions.detail.waiting_description')"
          />
          <UAlert
            v-if="data.frozen && data.frozenReason"
            icon="i-lucide-snowflake"
            color="warning"
            variant="subtle"
            :title="t('huvela.recruiting.requisitions.detail.frozen_title')"
            :description="data.frozenReason"
          />
          <UAlert
            v-if="data.pendingAmendment"
            icon="i-lucide-git-pull-request"
            color="info"
            variant="subtle"
            :title="t('huvela.recruiting.requisitions.detail.amendment_title', { revision: data.pendingAmendment.revision })"
            :description="t('huvela.recruiting.requisitions.detail.amendment_description', {
              changes: data.pendingAmendment.materialChanges.map((change) => t(`huvela.recruiting.requisitions.material.${change}`)).join(', '),
              slots: data.pendingAmendment.slots,
              budget: budgetText(data.pendingAmendment.budget),
            })"
          />
          <div
            v-if="data.actions.length > 0 || canOpen"
            class="flex flex-wrap gap-2"
          >
            <UButton
              v-if="data.actions.includes('submit')"
              icon="i-lucide-send"
              :label="t('huvela.recruiting.requisitions.actions.submit')"
              :loading="commands.submit.pending"
              @click="submit"
            />
            <UButton
              v-if="data.actions.includes('authorise')"
              icon="i-lucide-check"
              :label="t('huvela.recruiting.requisitions.actions.authorise')"
              :loading="commands.authorise.pending"
              @click="authorise"
            />
            <UButton
              v-if="canOpen"
              icon="i-lucide-briefcase"
              :label="t('huvela.recruiting.requisitions.actions.open_opening')"
              @click="openingOpen = true"
            />
            <UButton
              v-if="data.actions.includes('edit')"
              color="neutral"
              variant="outline"
              :label="t('huvela.recruiting.requisitions.actions.edit')"
              @click="editOpen = true"
            />
            <UButton
              v-if="data.actions.includes('amend')"
              color="neutral"
              variant="outline"
              :label="t('huvela.recruiting.requisitions.actions.amend')"
              @click="amendOpen = true"
            />
            <UButton
              v-if="data.actions.includes('freeze')"
              color="neutral"
              variant="outline"
              :label="t('huvela.recruiting.requisitions.actions.freeze')"
              @click="freezeOpen = true"
            />
            <UButton
              v-if="data.actions.includes('unfreeze')"
              color="neutral"
              variant="outline"
              :label="t('huvela.recruiting.requisitions.actions.unfreeze')"
              :loading="commands.unfreeze.pending"
              @click="unfreeze"
            />
            <UButton
              v-if="data.actions.includes('cancel')"
              color="error"
              variant="outline"
              :label="t('huvela.recruiting.requisitions.actions.cancel')"
              @click="cancelOpen = true"
            />
          </div>

          <dl class="grid gap-4 @3xl:grid-cols-3">
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.requisitions.fields.legal_entity') }}
              </dt>
              <dd>{{ data.legalEntity.name ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.requisitions.fields.establishment') }}
              </dt>
              <dd>{{ data.establishment?.name ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.requisitions.fields.unit') }}
              </dt>
              <dd>{{ data.unit.name ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.requisitions.fields.job') }}
              </dt>
              <dd>{{ data.job.name ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.requisitions.fields.kind') }}
              </dt>
              <dd>{{ t(`huvela.recruiting.requisitions.kinds.${data.kind}`) }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.requisitions.fields.cost_centre') }}
              </dt>
              <dd>{{ data.costCentre?.name ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.requisitions.fields.budget') }}
              </dt>
              <dd>{{ budgetText(data.budget) }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.requisitions.fields.range') }}
              </dt>
              <dd>
                <template v-if="latestRange">
                  {{ budgetText(latestRange) }}
                  <span class="block text-sm text-muted">{{ latestRange.reference }}</span>
                </template>
                <template v-else>
                  {{ t('huvela.recruiting.requisitions.detail.no_range') }}
                </template>
              </dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.requisitions.fields.valid_until') }}
              </dt>
              <dd>{{ data.validUntil ? format.date(data.validUntil) : '—' }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.requisitions.fields.requester') }}
              </dt>
              <dd>{{ data.requester?.name ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.requisitions.fields.hiring_manager') }}
              </dt>
              <dd>{{ data.hiringManager?.name ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.recruiting.requisitions.fields.authorisation') }}
              </dt>
              <dd>
                {{ data.authorisation ? t(`huvela.recruiting.requisitions.means.${data.authorisation.means}`) : '—' }}
                <span
                  v-if="data.authorisation?.at"
                  class="block text-sm text-muted"
                >{{ format.instant(data.authorisation.at) }}</span>
              </dd>
            </div>
          </dl>

          <section class="flex flex-col gap-2">
            <ImansSectionHeader
              :title="t('huvela.recruiting.requisitions.detail.slots_title')"
              :description="t('huvela.recruiting.requisitions.detail.slots_summary', { free: data.slots.free, pending: data.slots.pending, reserved: data.slots.reserved, consumed: data.slots.consumed })"
            />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="slot in data.slotLines"
                :key="slot.id"
                class="flex min-h-16 flex-wrap items-center gap-2 py-2"
              >
                <span class="font-medium text-highlighted">{{ t('huvela.recruiting.requisitions.detail.slot', { ordinal: slot.ordinal }) }}</span>
                <UBadge
                  color="neutral"
                  variant="subtle"
                  :label="t(`huvela.recruiting.requisitions.slot_states.${slot.state}`)"
                />
                <span
                  v-if="slot.replaces === 'hidden'"
                  class="text-sm text-muted"
                >{{ t('huvela.recruiting.requisitions.detail.replacement') }}</span>
                <span
                  v-else-if="slot.replaces"
                  class="text-sm text-muted"
                >{{ t('huvela.recruiting.requisitions.detail.replaces', { name: slot.replaces.person.name ?? '—' }) }}</span>
              </li>
            </ul>
          </section>

          <section class="flex flex-col gap-2">
            <ImansSectionHeader :title="t('huvela.recruiting.requisitions.detail.revisions_title')" />
            <p
              v-if="data.revisions.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.recruiting.requisitions.detail.no_revisions') }}
            </p>
            <ul
              v-else
              class="flex flex-col divide-y divide-default"
            >
              <li
                v-for="revision in data.revisions"
                :key="revision.revision"
                class="flex min-h-16 flex-col gap-1 py-2"
              >
                <span class="font-medium text-highlighted">{{ t('huvela.recruiting.requisitions.detail.revision', { revision: revision.revision }) }} · {{ format.instant(revision.submittedAt) }}</span>
                <span class="text-sm text-muted">{{ t('huvela.recruiting.requisitions.detail.revision_terms', { slots: revision.slots, budget: budgetText(revision.budget) }) }}</span>
                <span
                  v-if="revision.materialChanges.length > 0"
                  class="text-sm text-muted"
                >{{ revision.materialChanges.map((change) => t(`huvela.recruiting.requisitions.material.${change}`)).join(', ') }}</span>
                <span
                  v-if="revision.reason"
                  class="text-sm"
                >{{ revision.reason }}</span>
              </li>
            </ul>
          </section>

          <RequisitionForm
            v-model:open="editOpen"
            :requisition="data"
            @saved="requisition.refresh()"
          />
          <RequisitionForm
            v-model:open="amendOpen"
            :requisition="data"
            mode="amend"
            @saved="requisition.refresh()"
          />
          <ReasonForm
            v-model:open="cancelOpen"
            :title="t('huvela.recruiting.requisitions.actions.cancel')"
            :intro="t('huvela.recruiting.requisitions.detail.cancel_intro')"
            :submit-label="t('huvela.recruiting.requisitions.actions.cancel')"
            :run="(reason) => withReason(commands.cancel, reason)"
          />
          <ReasonForm
            v-model:open="freezeOpen"
            :title="t('huvela.recruiting.requisitions.actions.freeze')"
            :intro="t('huvela.recruiting.requisitions.detail.freeze_intro')"
            :submit-label="t('huvela.recruiting.requisitions.actions.freeze')"
            :run="(reason) => withReason(commands.freeze, reason)"
          />
          <OpeningForm
            v-model:open="openingOpen"
            :requisition-id="data.id"
            @saved="opened"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
