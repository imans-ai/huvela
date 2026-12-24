<script setup lang="ts">
/**
 * The changes of one approved request, for the request page to embed: "change dates" and "cancel"
 * while the request can still be changed, and each change asked with its dates before and after and
 * its state; a waiting one can be withdrawn. Rows are at least `min-h-16` and stack in one column,
 * so the panel reads on a phone.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { useWithdrawRequest } from '../queries';
import AmendRequestForm from './AmendRequestForm.vue';
import CancelRequestForm from './CancelRequestForm.vue';
import { useRequestChanges } from './queries';
import type { ChangeLens, ChangeResult, ChangeView } from './types';

const props = withDefaults(defineProps<{ requestId: string; lens?: ChangeLens }>(), { lens: 'self' });
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const KEY = 'huvela.time_off_changes.panel';
const changes = useRequestChanges(() => props.requestId, () => props.lens);
const amendOpen = ref(false);
const cancelOpen = ref(false);
const withdrawing = ref<ChangeView | null>(null);
const withdraw = useWithdrawRequest(() => withdrawing.value?.id ?? '');

const range = (periods: ChangeView['periods']) => periods.map(period => t('huvela.time_off_changes.amend.range', { from: format.date(period.startsOn), to: format.date(period.endsOn) })).join(' · ');
const stateColor = (state: ChangeView['state']) => (state === 'approved' ? 'success' : state === 'rejected' ? 'error' : state === 'pending' || state === 'returned' ? 'warning' : 'neutral');
const canWithdraw = (item: ChangeView) => item.state === 'pending' || item.state === 'returned';
const original = computed(() => changes.data);

async function saved(result: ChangeResult) {
  const key = result.kind === 'amendment' ? 'amendment_sent' : result.kind === 'cancellation' ? 'cancellation_sent' : 'cancelled';
  toast.add({ title: t(`${KEY}.toasts.${key}`), color: 'success', icon: 'i-lucide-check' });
  await changes.refresh();
  emit('changed');
}

async function onWithdraw(item: ChangeView) {
  const yes = await confirm({
    title: t(`${KEY}.withdraw.title`),
    description: t(`${KEY}.withdraw.description`),
    confirmLabel: t(`${KEY}.withdraw.confirm`),
    destructive: true,
  });
  if (!yes) return;
  withdrawing.value = item;
  const done = await withdraw.run({}, { expectedVersion: item.version });
  withdrawing.value = null;
  if (!done) {
    toast.add({ title: withdraw.message ?? t('huvela.errors.internal'), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t(`${KEY}.toasts.withdrawn`), color: 'success', icon: 'i-lucide-check' });
  await changes.refresh();
  emit('changed');
}
</script>

<template>
  <section
    class="flex flex-col gap-4"
    :aria-label="t(`${KEY}.title`)"
  >
    <HuvelaRegion :query="changes">
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <div
            v-if="data.changeable"
            class="flex flex-col gap-2 @3xl:flex-row"
          >
            <UButton
              :label="t(`${KEY}.amend`)"
              icon="i-lucide-calendar-cog"
              color="neutral"
              variant="outline"
              class="min-h-16 justify-center @3xl:min-h-0"
              @click="amendOpen = true"
            />
            <UButton
              :label="t(`${KEY}.cancel`)"
              icon="i-lucide-calendar-x"
              color="neutral"
              variant="outline"
              class="min-h-16 justify-center @3xl:min-h-0"
              @click="cancelOpen = true"
            />
          </div>
          <p
            v-else-if="data.waiting"
            class="text-sm text-muted"
          >
            {{ t(`${KEY}.waiting`) }}
          </p>
          <ul
            v-if="data.items.length > 0"
            class="flex flex-col divide-y divide-default rounded-md border border-default"
          >
            <li
              v-for="item in data.items"
              :key="item.id"
              class="flex min-h-16 flex-col gap-2 p-4 @3xl:flex-row @3xl:items-center @3xl:justify-between"
            >
              <div class="flex flex-col gap-1">
                <span class="font-medium text-highlighted">
                  {{ t(`${KEY}.kinds.${item.kind}`) }} · {{ item.number }}
                </span>
                <span
                  v-if="item.kind === 'amendment'"
                  class="text-sm text-default"
                >
                  {{ t(`${KEY}.from_to`, { before: range(original?.periods ?? []), after: range(item.periods) }) }}
                </span>
                <span
                  v-if="item.note"
                  class="text-sm text-muted"
                >
                  {{ item.note }}
                </span>
              </div>
              <div class="flex items-center gap-2">
                <UBadge
                  :label="t(`huvela.time_off_requests.states.${item.state}`)"
                  :color="stateColor(item.state)"
                  variant="subtle"
                />
                <UButton
                  v-if="canWithdraw(item)"
                  :label="t(`${KEY}.withdraw.action`)"
                  color="neutral"
                  variant="ghost"
                  :loading="withdraw.pending && withdrawing?.id === item.id"
                  @click="onWithdraw(item)"
                />
              </div>
            </li>
          </ul>
        </div>
        <AmendRequestForm
          v-model:open="amendOpen"
          :request-id="data.requestId"
          :version="data.version"
          :periods="data.periods"
          @saved="saved"
        />
        <CancelRequestForm
          v-model:open="cancelOpen"
          :request-id="data.requestId"
          :version="data.version"
          @saved="saved"
        />
      </template>
    </HuvelaRegion>
  </section>
</template>
