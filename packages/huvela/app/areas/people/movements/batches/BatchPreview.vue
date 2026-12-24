<script setup lang="ts">
/**
 * The preview of one Movement Batch: what it changes and for whom, as a grid of before and after
 * per field (`BatchGrid`: rows with errors pinned to the top, a bar counting the rows by
 * status, `]` to the next error), the findings of each row (errors block submission; the
 * country's warnings do not), rows whose basis changed, Period Impacts when the date is past, who
 * gains or loses access, and who approves.
 * Actions follow the batch's state: submit a draft, withdraw a draft or submitted batch, remove rows
 * (decisions taken are kept). A row of an applied batch is undone from its own Movement page, by a
 * Correction or a cancellation.
 */
import { ref } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import BatchGrid from './BatchGrid.vue';
import { useBatch, useRemoveBatchRows, useSubmitBatch, useWithdrawBatch } from './queries';
import { type BatchRowView, type BatchView, STATE_COLORS } from './types';

const props = defineProps<{ batchId: string }>();
const emit = defineEmits<{ changed: []; opened: [batchId: string] }>();

const { t } = useI18n();
const format = useTimeFormat();
const batch = useBatch(() => props.batchId);
const submit = useSubmitBatch(() => props.batchId);
const withdraw = useWithdrawBatch(() => props.batchId);
const remove = useRemoveBatchRows(() => props.batchId);
const message = ref<string | null>(null);
const withdrawing = ref(false);
const reason = ref('');

async function onSubmit(view: BatchView) {
  message.value = null;
  const result = await submit.run({}, { expectedVersion: view.version });
  if (!result) {
    message.value = submit.message ?? null;
    return;
  }
  message.value = result.status === 'split' ? t('huvela.people.movements_batches.preview.split_done', { count: result.batches.length }) : t('huvela.people.movements_batches.preview.submitted');
  await batch.refresh();
  emit('changed');
}

async function onWithdraw(view: BatchView) {
  message.value = null;
  const done = await withdraw.run({ reason: reason.value.trim() }, { expectedVersion: view.version });
  if (!done) {
    message.value = withdraw.message ?? null;
    return;
  }
  withdrawing.value = false;
  reason.value = '';
  await batch.refresh();
  emit('changed');
}

async function onRemove(view: BatchView, row: BatchRowView) {
  message.value = null;
  const done = await remove.run({ relationshipIds: [row.relationshipId], reason: null }, { expectedVersion: view.version });
  if (!done) {
    message.value = remove.message ?? null;
    return;
  }
  await batch.refresh();
  emit('changed');
}
</script>

<template>
  <HuvelaRegion :query="batch">
    <template #default="{ data: view }">
      <div class="flex flex-col gap-6">
        <ImansSectionHeader
          :title="t('huvela.people.movements_batches.preview.title', { type: t(`huvela.people.movements_batches.types.${view.type}`) })"
          :description="t('huvela.people.movements_batches.preview.summary', { date: format.date(view.effectiveDate), count: view.size })"
        >
          <template #actions>
            <UBadge
              :label="t(`huvela.people.movements_batches.states.${view.state}`)"
              :color="STATE_COLORS[view.state]"
              variant="subtle"
            />
          </template>
        </ImansSectionHeader>

        <div class="flex flex-wrap gap-3">
          <UButton
            v-if="view.can.submit"
            :label="t('huvela.people.movements_batches.preview.submit')"
            icon="i-lucide-send"
            color="primary"
            :loading="submit.pending"
            @click="onSubmit(view)"
          />
          <UButton
            v-if="view.can.withdraw"
            :label="t('huvela.people.movements_batches.preview.withdraw')"
            color="neutral"
            variant="outline"
            @click="withdrawing = true"
          />
          <UButton
            v-if="view.approvalCaseId"
            :label="t('huvela.people.movements_batches.preview.open_case')"
            :to="`/huvela/approvals/${view.approvalCaseId}`"
            color="neutral"
            variant="outline"
          />
          <UButton
            v-for="child in view.splitInto"
            :key="child"
            :label="t('huvela.people.movements_batches.preview.open_part')"
            color="neutral"
            variant="outline"
            @click="emit('opened', child)"
          />
        </div>
        <p
          v-if="message"
          class="text-sm"
          role="status"
        >
          {{ message }}
        </p>

        <div
          v-if="withdrawing"
          class="flex flex-col gap-3"
        >
          <UFormField
            name="reason"
            :label="t('huvela.people.movements_batches.fields.withdraw_reason')"
            required
          >
            <UTextarea
              v-model="reason"
              class="w-full"
              :rows="2"
            />
          </UFormField>
          <div class="flex gap-3">
            <UButton
              :label="t('huvela.people.movements_batches.preview.withdraw_confirm')"
              color="error"
              :disabled="!reason.trim()"
              :loading="withdraw.pending"
              @click="onWithdraw(view)"
            />
            <UButton
              :label="t('huvela.people.movements_batches.preview.keep')"
              color="neutral"
              variant="ghost"
              @click="withdrawing = false"
            />
          </div>
        </div>

        <UAlert
          v-if="view.counts.errors > 0"
          color="error"
          variant="subtle"
          icon="i-lucide-circle-alert"
          :title="t('huvela.people.movements_batches.preview.errors', { count: view.counts.errors })"
          :description="t('huvela.people.movements_batches.preview.errors_help')"
        />
        <UAlert
          v-if="view.counts.stale > 0"
          color="warning"
          variant="subtle"
          icon="i-lucide-history"
          :title="t('huvela.people.movements_batches.preview.stale', { count: view.counts.stale })"
          :description="t('huvela.people.movements_batches.preview.stale_help')"
        />
        <UAlert
          v-if="view.retroactive"
          color="warning"
          variant="subtle"
          icon="i-lucide-calendar-clock"
          :title="t('huvela.people.movements_batches.preview.retroactive')"
          :description="t('huvela.people.movements_batches.preview.retroactive_help')"
        />

        <section class="flex flex-col gap-2">
          <h3 class="text-sm font-medium text-highlighted">
            {{ t('huvela.people.movements_batches.preview.approvers') }}
          </h3>
          <ul class="flex flex-col gap-1 text-sm">
            <li
              v-for="stage in view.approvers"
              :key="stage.key"
            >
              {{ stage.label ? t(stage.label) : stage.key }}
            </li>
          </ul>
          <p class="text-sm text-muted">
            {{ t('huvela.people.movements_batches.preview.approvers_help') }}
          </p>
        </section>

        <section class="flex flex-col gap-2">
          <h3 class="text-sm font-medium text-highlighted">
            {{ t('huvela.people.movements_batches.preview.access') }}
          </h3>
          <p
            v-if="view.accessDiff === null"
            class="text-sm text-muted"
          >
            {{ t('huvela.people.movements_batches.preview.access_hidden') }}
          </p>
          <p
            v-else-if="view.accessDiff.changes.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.people.movements_batches.preview.access_none') }}
          </p>
          <ul
            v-else
            class="flex flex-col gap-1 text-sm"
          >
            <li
              v-for="change in view.accessDiff.changes"
              :key="change.grantId"
            >
              {{ t('huvela.people.movements_batches.preview.access_change', {
                user: change.userName ?? t('huvela.people.movements_batches.preview.someone'),
                gained: change.gained.length,
                lost: change.lost.length,
              }) }}
            </li>
          </ul>
        </section>

        <p
          v-if="view.hiddenRows > 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.people.movements_batches.preview.hidden_rows', { count: view.hiddenRows }) }}
        </p>

        <BatchGrid
          :view="view"
          :removing="remove.pending"
          @remove="onRemove(view, $event)"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
