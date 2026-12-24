<script setup lang="ts">
import { useAccess } from '../../kernel/access';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../kernel/screens';
import { api, copy, type Pending } from './model';
import PaperForm from './PaperForm.vue';

defineOptions({ name: 'IssuancePending' });

const props = defineProps<{ team?: boolean }>();
const { t, te, d } = useI18n();
const { mayOpen } = useAccess();
const days = ref(7);
const query = useHuvelaQuery<Pending[]>(() => `${api}/${props.team ? 'team' : 'pending'}`, { query: () => props.team ? {} : { olderThanDays: days.value }, isEmpty: rows => !rows.length });
const command = useHuvelaCommand<{ issuanceId: string }, { routedTo: 'worker' | 'counter' }>('POST', () => `${api}/${props.team ? 'remind' : 'counter-reminder'}`);
const notice = ref<'worker' | 'counter' | 'paper'>();
const paper = ref<string>();
async function remind(id: string) {
  const result = await command.run({ issuanceId: id });
  if (result) notice.value = result.routedTo;
}
async function saved() {
  notice.value = 'paper';
  await query.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-6">
    <ImansSectionHeader
      :title="t(`${copy}.nav.${team ? 'team_received' : 'pending'}`)"
      :description="t(`${copy}.nav.${team ? 'team_received_description' : 'pending_description'}`)"
    />
    <UFormField
      v-if="!team"
      :label="t(`${copy}.pending.overdue_after`)"
      class="self-start"
    >
      <UInput
        :model-value="days"
        type="number"
        min="0"
        max="365"
        @update:model-value="days = Math.max(0, Math.min(365, Math.trunc(Number($event)) || 0))"
      />
    </UFormField>
    <UAlert
      v-if="notice"
      color="success"
      icon="i-lucide-check"
      :title="t(`${copy}.pending.sent_${notice}`)"
    />
    <ImansFormError
      v-if="command.message"
      :message="command.message"
    />
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-package-check', title: t(`${copy}.pending.empty`) }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-3">
          <li
            v-for="row in data"
            :key="row.id"
          >
            <UCard>
              <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-center @3xl:justify-between">
                <div class="flex flex-col gap-2">
                  <p class="font-medium">
                    {{ row.name ?? t(`${copy}.pending.hidden`) }}
                  </p>
                  <p class="text-sm text-muted">
                    {{ d(new Date(row.performedAt)) }} · {{ t(`${copy}.pending.age`, row.age) }}
                  </p>
                  <div class="flex flex-wrap gap-2">
                    <UBadge
                      v-for="kind in row.kinds"
                      :key="kind"
                      color="neutral"
                      variant="subtle"
                    >
                      {{ t(`${copy}.kind.${te(`${copy}.kind.${kind}`) ? kind : 'other'}`) }}
                    </UBadge>
                    <UBadge
                      v-if="row.awaitingLogin"
                      color="warning"
                      variant="subtle"
                    >
                      {{ t(`${copy}.pending.no_login`) }}
                    </UBadge>
                    <UBadge
                      v-if="row.overdue"
                      color="warning"
                      variant="subtle"
                    >
                      {{ t(`${copy}.pending.overdue`) }}
                    </UBadge>
                    <UBadge
                      v-if="row.outcome"
                      color="neutral"
                      variant="subtle"
                    >
                      {{ t(`${copy}.state.${row.outcome}`) }}
                    </UBadge>
                    <UBadge
                      v-if="row.disputed?.length"
                      color="warning"
                      variant="subtle"
                    >
                      {{ t(`${copy}.state.disputed`) }}
                    </UBadge>
                  </div>
                  <ul
                    v-if="row.disputed?.length"
                    class="list-disc ps-4 text-sm"
                  >
                    <li
                      v-for="line in row.disputed"
                      :key="line.id"
                    >
                      {{ line.label }}
                    </li>
                  </ul>
                </div>
                <div class="flex flex-wrap gap-2">
                  <UButton
                    v-if="row.canRemind"
                    variant="outline"
                    icon="i-lucide-bell"
                    class="min-h-16"
                    :loading="command.pending"
                    @click="remind(row.id)"
                  >
                    {{ t(`${copy}.pending.remind`) }}
                  </UButton>
                  <UButton
                    v-if="!team && row.canRemind && mayOpen('huvela.issuance.confirm_on_behalf')"
                    variant="outline"
                    icon="i-lucide-printer"
                    class="min-h-16"
                    @click="paper = row.id"
                  >
                    {{ t(`${copy}.paper.title`) }}
                  </UButton>
                </div>
              </div>
            </UCard>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <PaperForm
      v-if="paper"
      :issuance-id="paper"
      @close="paper = undefined"
      @saved="saved"
    />
  </section>
</template>
