<script setup lang="ts">
import { ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.moderation_access' }],
  permission: 'huvela.intranet.moderation_access',
});

const { t } = useI18n();
const base = '/api/huvela/ui/intranet/moderation-access';
const key = 'huvela.intranet.communities';
type Purpose = 'legal' | 'ethics' | 'reported_item' | 'orphaned';
interface CaseRow { id: string; spaceId: string; purpose: Purpose; reference: string | null; version: number; mine: boolean; closed: boolean; approved: boolean; exportApproved: boolean }
const cases = useHuvelaQuery<{ items: CaseRow[] }>(base, { isEmpty: ({ items }) => !items.length });
const selected = ref<string | null>(null);
const action = ref<'approve' | 'close'>('approve');
const change = useHuvelaCommand<{ exportApproval?: boolean }, { version: number }>('POST', () => `${base}/${selected.value}/${action.value}`);
const contentId = ref<string | null>(null);
type Content = { space: { name: string }; items: { id: string; variants: { locale: string; title: string; bodyHtml: string }[] }[] };
const content = useHuvelaQuery<Content>(() => contentId.value ? `${base}/${contentId.value}` : base);
const open = ref(false);
const draft = ref({ spaceId: '', purpose: 'legal' as Purpose, reason: '', reference: '', from: '', to: '', caseId: '', holdId: '' });
const create = useHuvelaCommand<{ spaceId: string; purpose: Purpose; reason: string; reference?: string; from?: string; to?: string; caseId?: string; holdId?: string }, { id: string }>('POST', base);
async function submit() {
  const { spaceId, purpose, reason, reference, from, to, caseId, holdId } = draft.value;
  if (!await create.run({ spaceId, purpose, reason, reference: reference || undefined, from: from || undefined, to: to || undefined, caseId: caseId || undefined, holdId: holdId || undefined })) return;
  open.value = false;
  await cases.refresh();
}
async function decide(row: CaseRow, next: 'approve' | 'close', exportApproval = false) {
  selected.value = row.id;
  action.value = next;
  if (await change.run({ exportApproval }, { expectedVersion: row.version })) {
    contentId.value = null;
    await cases.refresh();
  }
}
</script>

<template>
  <ImansPage
    id="huvela-intranet-moderation-access"
    width="full"
  >
    <UButton
      :label="t(`${key}.open_access`)"
      icon="i-lucide-plus"
      @click="open = true"
    />
    <ImansFormSlideover
      v-model:open="open"
      :title="t(`${key}.open_access`)"
      form-id="open-moderation-access"
      :loading="create.pending"
      :dirty="draft.reason.length > 0"
    >
      <form
        id="open-moderation-access"
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <ImansFormError
          v-if="create.message"
          :message="create.message"
        />
        <UFormField
          name="spaceId"
          :label="t(`${key}.space_id`)"
          required
        >
          <UInput
            v-model="draft.spaceId"
            required
          />
        </UFormField>
        <UFormField
          name="purpose"
          :label="t(`${key}.purpose`)"
          required
        >
          <URadioGroup
            v-model="draft.purpose"
            :items="(['legal', 'ethics', 'reported_item', 'orphaned'] as const).map((value) => ({ value, label: t(`${key}.${value}`) }))"
          />
        </UFormField>
        <UFormField
          name="reason"
          :label="t(`${key}.reason`)"
          required
        >
          <UTextarea
            v-model="draft.reason"
            :maxlength="1000"
            required
          />
        </UFormField>
        <template v-if="draft.purpose === 'legal' || draft.purpose === 'ethics'">
          <UFormField
            name="reference"
            :label="t(`${key}.reference`)"
            required
          >
            <UInput
              v-model="draft.reference"
              required
            />
          </UFormField>
          <UFormField
            name="from"
            :label="t(`${key}.from`)"
            required
          >
            <UInput
              v-model="draft.from"
              type="date"
              required
            />
          </UFormField>
          <UFormField
            name="to"
            :label="t(`${key}.to`)"
            required
          >
            <UInput
              v-model="draft.to"
              type="date"
              required
            />
          </UFormField>
          <UFormField
            v-if="draft.purpose === 'legal'"
            name="holdId"
            :label="t(`${key}.hold_id`)"
          >
            <UInput v-model="draft.holdId" />
          </UFormField>
        </template>
        <UFormField
          v-if="draft.purpose === 'reported_item'"
          name="caseId"
          :label="t(`${key}.case_id`)"
          required
        >
          <UInput
            v-model="draft.caseId"
            required
          />
        </UFormField>
      </form>
    </ImansFormSlideover>
    <ImansFormError
      v-if="change.message"
      :message="change.message"
    />
    <HuvelaRegion :query="cases">
      <template #default="{ data }">
        <ul class="flex flex-col divide-y divide-default">
          <li
            v-for="row in data.items"
            :key="row.id"
            class="flex min-h-16 flex-col gap-2 py-3"
          >
            <strong>{{ t(`${key}.${row.purpose}`) }}</strong>
            <span
              v-if="row.reference"
              class="text-sm text-muted"
            >{{ row.reference }}</span>
            <div
              v-if="!row.closed"
              class="flex flex-wrap gap-2"
            >
              <UButton
                v-if="row.mine && (row.approved || row.purpose === 'reported_item' || row.purpose === 'orphaned')"
                :label="t(`${key}.read_access`)"
                @click="contentId = row.id"
              />
              <UButton
                v-if="!row.mine && !row.approved && (row.purpose === 'legal' || row.purpose === 'ethics')"
                :label="t(`${key}.approve_access`)"
                :disabled="change.pending"
                @click="decide(row, 'approve')"
              />
              <UButton
                v-if="!row.mine && row.purpose === 'legal' && row.approved && !row.exportApproved"
                :label="t(`${key}.approve_export`)"
                :disabled="change.pending"
                @click="decide(row, 'approve', true)"
              />
              <UButton
                v-if="row.mine && row.exportApproved"
                :label="t(`${key}.export`)"
                :href="`${base}/${row.id}/export`"
                external
              />
              <UButton
                v-if="row.mine"
                :label="t(`${key}.close_access`)"
                color="neutral"
                variant="outline"
                :disabled="change.pending"
                @click="decide(row, 'close')"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <HuvelaRegion
      v-if="contentId"
      :query="content"
    >
      <template #default="{ data }">
        <h2 class="font-heading text-lg font-semibold">
          {{ data.space.name }}
        </h2>
        <article
          v-for="item in data.items"
          :key="item.id"
          class="flex flex-col gap-2 py-3"
        >
          <section
            v-for="variant in item.variants"
            :key="variant.locale"
          >
            <h3 class="font-medium">
              {{ variant.title }}
            </h3>
            <!-- eslint-disable-next-line vue/no-v-html -->
            <div v-html="variant.bodyHtml" />
          </section>
        </article>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
