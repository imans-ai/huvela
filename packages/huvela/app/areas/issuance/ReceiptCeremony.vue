<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../kernel/screens';
import { api, copy, type Sitting, type Statement } from './model';
import StatementView from './StatementView.vue';

const props = defineProps<{ sittings: Sitting[] }>();
type Result = { confirmed: number; disputed: number };
const emit = defineEmits<{ confirmed: [Result] }>();
const { t, d, locale } = useI18n();
const unchecked = ref<Record<string, string>>({});
const sent = ref(false);
const issuanceIds = computed(() => props.sittings.map(r => r.id));
const disputes = computed(() => Object.entries(unchecked.value).map(([lineId, account]) => ({ lineId, account })));
const query = useHuvelaQuery<{ hash: string | null; locale?: string; items: Statement[]; acceptedIds: string[] }>(`${api}/ceremony`, {
  query: () => ({ issuanceIds: issuanceIds.value.join(','), disputed: Object.keys(unchecked.value).join(',') || undefined, locale: locale.value }),
});
const command = useHuvelaCommand<{ issuanceIds: string[]; disputedLines: { lineId: string; account: string }[]; hash: string | null; locale?: string; confirmed: boolean }, Result>('POST', `${api}/confirm`);

function change(lineId: string, received: boolean | 'indeterminate') {
  if (received === true) {
    const { [lineId]: _removed, ...remaining } = unchecked.value;
    unchecked.value = remaining;
  }
  else unchecked.value[lineId] = '';
}

async function submit() {
  const shown = query.data;
  if (!shown || query.status !== 'ready' || sent.value || disputes.value.some(line => !line.account.trim())) return;
  const result = await command.run({ issuanceIds: issuanceIds.value, disputedLines: disputes.value, hash: shown.hash, locale: shown.locale, confirmed: true });
  if (!result) return;
  sent.value = true;
  emit('confirmed', result);
}
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <form
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <UCard
          v-for="sitting in sittings"
          :key="sitting.id"
        >
          <ImansSectionHeader
            :title="sitting.place"
            :description="d(new Date(sitting.performedAt))"
          />
          <ul class="flex flex-col gap-3">
            <li
              v-for="line in sitting.lines"
              :key="line.id"
              class="flex min-h-16 flex-col gap-3 rounded-lg border border-default p-4"
            >
              <div class="flex flex-wrap items-start justify-between gap-2">
                <p class="font-medium">
                  {{ line.quantity }} × {{ line.label }} <span v-if="line.size">({{ line.size }})</span>
                </p>
                <UBadge
                  color="neutral"
                  variant="subtle"
                >
                  {{ t(`${copy}.state.${line.id in unchecked ? 'disputed' : line.outcome ?? line.state}`) }}
                </UBadge>
              </div>
              <UCheckbox
                v-if="line.state === 'awaiting' && line.acceptanceState === 'pending'"
                :model-value="!(line.id in unchecked)"
                :label="t(`${copy}.received.got_it`, { item: line.label })"
                class="min-h-16 items-center"
                @update:model-value="change(line.id, $event)"
              />
              <UFormField
                v-if="line.id in unchecked"
                :label="t(`${copy}.received.account`)"
                :description="t(`${copy}.received.owner_queue`)"
                required
              >
                <UTextarea
                  v-model="unchecked[line.id]"
                  maxlength="2000"
                  class="w-full"
                  required
                />
              </UFormField>
              <template
                v-for="item in data.items.filter(item => item.request.id === line.acceptanceId)"
                :key="item.request.id"
              >
                <UAlert
                  v-if="!(line.id in unchecked) && line.state === 'awaiting' && !data.acceptedIds.includes(item.request.id)"
                  color="warning"
                  variant="soft"
                  icon="i-lucide-info"
                  :title="t(`${copy}.received.shared_term`)"
                />
                <details class="rounded-lg bg-elevated px-3">
                  <summary class="min-h-16 cursor-pointer py-4 font-medium">
                    {{ t(`${copy}.received.statement`) }}
                  </summary>
                  <div class="pb-3">
                    <StatementView :item="item" />
                  </div>
                </details>
              </template>
            </li>
          </ul>
        </UCard>
        <div class="sticky bottom-0 z-10 flex flex-col gap-2 rounded-lg border border-default bg-default p-4">
          <ImansFormError
            v-if="command.message"
            :message="command.message"
          />
          <p class="text-sm text-muted">
            {{ t(`${copy}.received.consequence`, disputes.length) }}
          </p>
          <UButton
            type="submit"
            icon="i-lucide-check"
            class="min-h-16 justify-center"
            :loading="command.pending"
            :disabled="sent || ((!data.hash || data.items.some(item => data.acceptedIds.includes(item.request.id) && !item.builtIn)) && !disputes.length) || disputes.some(line => !line.account.trim())"
          >
            {{ t(`${copy}.received.confirm`) }}
          </UButton>
        </div>
      </form>
    </template>
  </HuvelaRegion>
</template>
