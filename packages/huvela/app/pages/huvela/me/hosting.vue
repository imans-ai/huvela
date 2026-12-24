<script setup lang="ts">
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
/**
 * Internal Opportunities I host and their Expressions of Interest (`/huvela/me/hosting`).
 */
definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.career.nav.hosting' }],
  permission: 'huvela.career.opportunities_host',
});

const { t } = useI18n();
type Expression = { id: string; note?: string; state: string; version?: number };
type Opportunity = { id: string; title: string; description: string; state: string; version: number; expressions: Expression[] };
const key = 'huvela.career_opportunities.';
const query = useHuvelaQuery<Opportunity[]>('/api/huvela/ui/career/hosting', { isEmpty: rows => !rows.length });
const publish = useHuvelaCommand<{ opportunityId: string }, unknown>('POST', '/api/huvela/ui/career/opportunity-publish');
const select = useHuvelaCommand<{ expressionId: string; reason: string; notSelected: boolean }, unknown>('POST', '/api/huvela/ui/career/opportunity-select');
const selected = ref<{ row: Expression; notSelected: boolean } | null>(null);
const form = reactive({ reason: '' });
const schema = z.object({ reason: z.string().trim().min(1).max(4000) });
const open = computed({
  get: () => selected.value !== null,
  set: (value: boolean) => {
    if (!value) selected.value = null;
  },
});
const label = computed(() => t(key + (selected.value?.notSelected ? 'reject_interest' : 'select_interest')));
function decide(row: Expression, notSelected: boolean) {
  form.reason = '';
  selected.value = { row, notSelected };
}
async function decideInterest() {
  const item = selected.value;
  if (item && await select.run({ expressionId: item.row.id, reason: form.reason, notSelected: item.notSelected }, { expectedVersion: item.row.version })) {
    selected.value = null;
    await query.refresh();
  }
}
async function publishOpportunity(row: Opportunity) {
  if (await publish.run({ opportunityId: row.id }, { expectedVersion: row.version })) await query.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-hosting"
    width="medium"
  >
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-door-open', title: t('huvela.career_opportunities.empty') }"
    >
      <template #default="{ data }">
        <ImansFormError
          v-if="publish.message"
          :message="publish.message"
        />
        <ul class="space-y-3">
          <li
            v-for="row in data"
            :key="row.id"
            class="min-h-16 rounded-lg border border-default p-4"
          >
            <h2>{{ row.title }}</h2>
            <p>{{ row.description }}</p>
            <UButton
              v-if="row.state === 'draft'"
              :label="t(key + 'publish')"
              :loading="publish.pending"
              @click="publishOpportunity(row)"
            />
            <ul>
              <li
                v-for="entry in row.expressions"
                :key="entry.id"
              >
                {{ t(`huvela.career_opportunities.interest.${entry.state}`) }}<span v-if="entry.note"> — {{ entry.note }}</span>
                <div
                  v-if="entry.state === 'submitted'"
                  class="flex flex-wrap gap-2"
                >
                  <UButton
                    :label="t(key + 'select_interest')"
                    @click="decide(entry, false)"
                  />
                  <UButton
                    :label="t(key + 'reject_interest')"
                    variant="outline"
                    @click="decide(entry, true)"
                  />
                </div>
              </li>
            </ul>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      :title="label"
      form-id="opportunity-selection"
      :submit-label="label"
      :loading="select.pending"
    >
      <UForm
        id="opportunity-selection"
        :state="form"
        :schema="schema"
        class="space-y-4"
        @submit="decideInterest"
      >
        <UFormField
          name="reason"
          :label="t('huvela.career_promotions.justification')"
          required
        >
          <UTextarea
            v-model="form.reason"
            class="w-full"
          />
        </UFormField>
        <ImansFormError
          v-if="select.message"
          :message="select.message"
        />
      </UForm>
    </ImansFormSlideover>
  </ImansPage>
</template>
