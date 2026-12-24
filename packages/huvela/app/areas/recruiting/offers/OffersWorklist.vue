<script setup lang="ts">
import { computed, ref } from 'vue';
import { useQuantityFormat } from '../../../kernel/quantities';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { RangeBar } from '../../../kernel/visual';

interface Offer {
  id: string;
  candidacyId: string;
  candidateName: string | null;
  version: number;
  revision: number;
  state: string;
  hiringCaseId: string | null;
  terms: null | { amount: string; currency: string; payPeriod: string; start: string; expiresOn: string; extras: string | null; conditions: string | null; range: null | { min: string; max: string; currency: string; payPeriod: string } };
}

interface Choice { id: string; candidateName: string | null; opening: string; slots: { id: string; ordinal: number }[] }

const base = '/api/huvela/ui/recruiting/offers';
const { t } = useI18n();
const quantity = useQuantityFormat();
const time = useTimeFormat();
const key = 'huvela.recruiting.offers';
const worklist = useHuvelaQuery<Offer[]>(base, { isEmpty: rows => rows.length === 0 });
const choices = useHuvelaQuery<Choice[]>(`${base}/choices`);
const command = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', base);
const editing = ref<string | null>(null);
const reason = ref('');
const evidence = ref<File | null>(null);
const fileError = ref(false);
const formOpen = ref(false);
const revising = ref<Offer | null>(null);
const candidacyId = ref<string>();
const slotId = ref<string>();
const amount = ref('');
const start = ref('');
const expiry = ref('');
const extras = ref('');
const conditions = ref('');
const candidates = computed(() => (choices.data ?? []).map(choice => ({ value: choice.id, label: `${choice.candidateName ?? t(`${key}.candidate`)} — ${choice.opening}` })));
const slots = computed(() => (choices.data?.find(choice => choice.id === candidacyId.value)?.slots ?? [])
  .map(slot => ({ value: slot.id, label: t(`${key}.slot`, { number: slot.ordinal }) })));

function editTerms(item: Offer | null) {
  revising.value = item;
  candidacyId.value = undefined;
  slotId.value = undefined;
  amount.value = item?.terms?.amount ?? '';
  start.value = item?.terms?.start ?? '';
  expiry.value = item?.terms?.expiresOn ?? '';
  extras.value = item?.terms?.extras ?? '';
  conditions.value = item?.terms?.conditions ?? '';
  formOpen.value = true;
}

async function saveTerms() {
  const item = revising.value;
  const saved = await command.run({ ...(item ? { action: 'revise', id: item.id, version: item.version } : { action: 'draft', candidacyId: candidacyId.value, slotId: slotId.value }),
    amount: amount.value, start: start.value, expiresOn: expiry.value, extras: extras.value, conditions: conditions.value });
  if (!saved) return;
  formOpen.value = false;
  await Promise.all([choices.refresh(), worklist.refresh()]);
}

function format(amount: string | number, currency: string) {
  return quantity.money({ amount: String(amount), currency });
}

function scale(item: Offer) {
  const terms = item.terms;
  const range = terms?.range;
  if (!terms || !range || terms.currency !== range.currency || terms.payPeriod !== range.payPeriod) return null;
  const min = Number(range.min);
  const max = Number(range.max);
  const mid = (min + max) / 2;
  return { min, mid, max, value: Number(terms.amount), valueLabel: format(terms.amount, terms.currency),
    scaleLabels: { min: format(min, range.currency), mid: format(mid, range.currency), max: format(max, range.currency) } };
}

function select(item: Offer) {
  editing.value = item.id;
  reason.value = '';
  evidence.value = null;
  fileError.value = false;
}

async function run(item: Offer, action: string) {
  let proof: Record<string, string> = {};
  if (action === 'accept') {
    const file = evidence.value;
    if (!file || file.size > 5_000_000) {
      fileError.value = true;
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    proof = { means: 'signed_copy', name: file.name, pdf: btoa(binary) };
  }
  const saved = await command.run({ action, id: item.id, version: item.version, revision: item.revision, reason: reason.value, initiator: 'organization', ...proof });
  if (saved) {
    editing.value = null;
    await Promise.all([choices.refresh(), worklist.refresh()]);
  }
}
</script>

<template>
  <UButton
    v-if="candidates.length"
    :label="t(`${key}.new`)"
    @click="editTerms(null)"
  />
  <USlideover
    v-model:open="formOpen"
    :title="t(`${key}.${revising ? 'revise' : 'new'}`)"
  >
    <template #body>
      <form
        class="flex flex-col gap-4"
        @submit.prevent="saveTerms"
      >
        <template v-if="!revising">
          <UFormField :label="t(`${key}.candidate`)">
            <USelect
              v-model="candidacyId"
              :items="candidates"
              @update:model-value="slotId = undefined"
            />
          </UFormField>
          <UFormField :label="t(`${key}.slot`, { number: '' })">
            <USelect
              v-model="slotId"
              :items="slots"
            />
          </UFormField>
        </template>
        <UFormField :label="t(`${key}.pay`)">
          <UInput
            v-model="amount"
            inputmode="decimal"
            required
          />
        </UFormField>
        <UFormField :label="t(`${key}.start`)">
          <UInput
            v-model="start"
            type="date"
            required
          />
        </UFormField>
        <UFormField :label="t(`${key}.expiry`)">
          <UInput
            v-model="expiry"
            type="date"
            required
          />
        </UFormField>
        <UFormField :label="t(`${key}.extras`)">
          <UTextarea v-model="extras" />
        </UFormField>
        <UFormField :label="t(`${key}.conditions`)">
          <UTextarea v-model="conditions" />
        </UFormField>
        <ImansFormError
          v-if="command.message"
          :message="command.message"
        />
        <UButton
          type="submit"
          :label="t(`${key}.save`)"
          :disabled="!revising && (!candidacyId || !slotId)"
          :loading="command.pending"
        />
      </form>
    </template>
  </USlideover>
  <HuvelaRegion
    :query="worklist"
    :empty="{ icon: 'i-lucide-file-signature', title: t(`${key}.empty`), description: t(`${key}.${candidates.length ? 'empty_can_create' : 'empty_no_candidates'}`) }"
  >
    <template #default="{ data }">
      <ul class="divide-y divide-default">
        <li
          v-for="item in data"
          :key="item.id"
          class="flex flex-col gap-4 py-4"
        >
          <div class="flex flex-wrap items-center gap-3">
            <UButton
              variant="link"
              :to="`/huvela/recruiting/candidacies/${item.candidacyId}`"
              :label="item.candidateName ?? t(`${key}.candidate`)"
            />
            <UBadge :label="t(`${key}.states.${item.state}`)" />
            <span v-if="item.terms">{{ t(`${key}.expires`, { date: time.date(item.terms.expiresOn) }) }}</span>
          </div>
          <template v-if="item.terms">
            <RangeBar
              v-if="scale(item)"
              v-bind="scale(item)!"
              :label="t(`${key}.range`)"
            />
            <p v-else>
              {{ format(item.terms.amount, item.terms.currency) }}
            </p>
            <div class="flex flex-wrap gap-2">
              <UButton
                v-if="['draft', 'pending_approval', 'approved', 'sent'].includes(item.state)"
                variant="outline"
                :label="t(`${key}.revise`)"
                @click="editTerms(item)"
              />
              <UButton
                v-if="item.state === 'draft'"
                :label="t(`${key}.submit`)"
                @click="run(item, 'submit')"
              />
              <UButton
                v-if="item.state === 'approved'"
                :label="t(`${key}.send`)"
                @click="run(item, 'send')"
              />
              <UButton
                v-if="['draft', 'pending_approval', 'approved', 'sent', 'accepted'].includes(item.state)"
                variant="outline"
                :label="t(`${key}.actions`)"
                @click="select(item)"
              />
              <UButton
                v-if="item.hiringCaseId"
                variant="link"
                :to="`/huvela/journeys/hiring/${item.hiringCaseId}`"
                :label="t(`${key}.case`)"
              />
            </div>
            <div
              v-if="editing === item.id"
              class="flex flex-col gap-3"
            >
              <UFormField
                v-if="item.state === 'sent'"
                :label="t(`${key}.signed_pdf`)"
                :error="fileError ? t(`${key}.errors.evidence_pdf_required`) : undefined"
              >
                <UFileUpload
                  v-model="evidence"
                  accept="application/pdf"
                />
              </UFormField>
              <UButton
                v-if="item.state === 'sent'"
                :disabled="!evidence"
                :label="t(`${key}.accept`)"
                @click="run(item, 'accept')"
              />
              <UFormField :label="t(`${key}.reason`)">
                <UTextarea v-model="reason" />
              </UFormField>
              <div class="flex flex-wrap gap-2">
                <UButton
                  v-if="item.state === 'sent'"
                  :disabled="!reason.trim()"
                  :label="t(`${key}.decline`)"
                  @click="run(item, 'decline')"
                />
                <UButton
                  :disabled="!reason.trim()"
                  :label="t(`${key}.${item.state === 'accepted' ? 'void' : 'withdraw'}`)"
                  @click="run(item, item.state === 'accepted' ? 'void' : 'withdraw')"
                />
              </div>
            </div>
          </template>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
  <ImansFormError
    v-if="command.message"
    :message="command.message"
  />
</template>
