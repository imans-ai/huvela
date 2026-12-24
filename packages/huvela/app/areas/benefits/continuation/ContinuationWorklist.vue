<script setup lang="ts">
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import ContinuationHistory from './ContinuationHistory.vue';

interface Offer { id: string; version: number; endedOn: string | null; personName: string | null }
const { t } = useI18n();
const session = useImansSession();
const rows = useHuvelaQuery<Offer[]>('/api/huvela/ui/benefits/continuations', { isEmpty: rows => rows.length === 0 });
const selected = shallowRef<Offer>();
const open = ref(false);
const formId = useId();
const reviewSchema = z.object({ modality: z.enum(['dismissed_without_cause', 'retirement', 'other', 'unknown']),
  contribution: z.enum(['premium', 'employer_paid', 'copayment_only', 'unknown']), months: z.number().int().min(0).max(1200),
  externalPremiums: z.array(z.object({ month: z.iso.date(), documentId: z.uuid() })).optional() });
const schema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('not_applicable'), reason: z.string().trim().min(1).max(1000), review: reviewSchema }),
  z.object({ outcome: z.literal('offered'), reason: z.string().trim().min(1).max(1000), review: reviewSchema,
    letterId: z.uuid(), deliveredOn: z.iso.date(), deliveryReference: z.string().trim().min(1).max(160) }),
]);
type Review = z.infer<typeof reviewSchema>;
const initial = () => ({ outcome: 'offered' as 'offered' | 'not_applicable', reason: '', review: { modality: 'unknown', contribution: 'unknown', months: 0 } as Review,
  templateId: '', letterId: '', deliveredOn: '', deliveryReference: '' });
const state = reactive(initial());
const decision = useHuvelaCommand<z.infer<typeof schema> & { offerId: string }, { id: string }>('POST', '/api/huvela/ui/benefits/continuations');
const letter = useHuvelaCommand<{ offerId: string; templateId: string; review: Review }, { id: string }>('POST', '/api/huvela/ui/benefits/continuation-letter');
const options = <T extends string>(values: readonly T[]) => values.map(value => ({ value, label: t(`huvela.benefits.continuation.${value}`) }));

function begin(row: Offer) {
  selected.value = row;
  Object.assign(state, initial());
  open.value = true;
}

async function generate() {
  const row = selected.value;
  const review = reviewSchema.safeParse(state.review);
  if (!row || !review.success || !z.uuid().safeParse(state.templateId).success) return;
  const generated = await letter.run({ offerId: row.id, templateId: state.templateId, review: review.data }, { expectedVersion: row.version });
  if (generated) state.letterId = generated.id;
}

async function save() {
  const row = selected.value;
  const parsed = schema.safeParse(state);
  if (!row || !parsed.success) return;
  if (await decision.run({ ...parsed.data, offerId: row.id }, { expectedVersion: row.version })) {
    open.value = false;
    await rows.refresh();
  }
}
</script>

<template>
  <HuvelaRegion
    :query="rows"
    :empty="{ icon: 'i-lucide-history', title: t('huvela.benefits.continuation.empty') }"
  >
    <template #default="{ data }">
      <ul class="divide-y divide-default">
        <li
          v-for="row in data"
          :key="row.id"
          class="flex flex-wrap items-center justify-between gap-3 py-4"
        >
          <div>
            <p class="font-medium">
              {{ row.personName ?? '—' }}
            </p>
            <p class="text-muted">
              {{ t('huvela.benefits.continuation.endedOn', { date: row.endedOn ?? '—' }) }}
            </p>
          </div>
          <UButton
            v-if="session.can('huvela.benefits.manage')"
            :label="t('huvela.benefits.continuation.review')"
            @click="begin(row)"
          />
        </li>
      </ul>
    </template>
  </HuvelaRegion>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.benefits.continuation.review')"
    :form-id="formId"
    :loading="decision.pending"
  >
    <UForm
      :id="formId"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <ContinuationHistory
        v-if="open && selected"
        :offer-id="selected.id"
      />
      <template v-if="state.review.contribution === 'premium'">
        <div
          v-for="(proof, index) in state.review.externalPremiums"
          :key="index"
          class="space-y-2"
        >
          <UFormField
            :label="t('huvela.benefits.operations.external_month')"
            :name="`review.externalPremiums.${index}.month`"
          >
            <UInput
              v-model="proof.month"
              type="date"
            />
          </UFormField>
          <UFormField
            :label="t('huvela.benefits.operations.external_document')"
            :name="`review.externalPremiums.${index}.documentId`"
          >
            <UInput v-model="proof.documentId" />
          </UFormField>
          <UButton
            variant="outline"
            :label="t('huvela.benefits.mine.remove_line')"
            @click="state.review.externalPremiums?.splice(index, 1)"
          />
        </div>
        <UButton
          variant="outline"
          :label="t('huvela.benefits.operations.add_external')"
          @click="(state.review.externalPremiums ??= []).push({ month: '', documentId: '' })"
        />
      </template>
      <UFormField
        name="outcome"
        :label="t('huvela.benefits.continuation.outcome')"
        required
      >
        <USelect
          v-model="state.outcome"
          :items="options(['offered', 'not_applicable'])"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="review.modality"
        :label="t('huvela.benefits.continuation.modality')"
        required
      >
        <USelect
          v-model="state.review.modality"
          :items="options(['dismissed_without_cause', 'retirement', 'other', 'unknown'])"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="review.contribution"
        :label="t('huvela.benefits.continuation.contribution')"
        required
      >
        <USelect
          v-model="state.review.contribution"
          :items="options(['premium', 'employer_paid', 'copayment_only', 'unknown'])"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="review.months"
        :label="t('huvela.benefits.continuation.months')"
        required
      >
        <UInput
          v-model.number="state.review.months"
          type="number"
          :min="0"
          :max="1200"
          class="w-full"
        />
      </UFormField>
      <template v-if="state.outcome === 'offered'">
        <UFormField
          name="templateId"
          :label="t('huvela.benefits.continuation.templateId')"
        >
          <UInput
            v-model="state.templateId"
            class="w-full"
          />
        </UFormField>
        <UButton
          type="button"
          variant="outline"
          :label="t('huvela.benefits.continuation.generate')"
          :loading="letter.pending"
          :disabled="!z.uuid().safeParse(state.templateId).success"
          @click="generate"
        />
        <ImansFormError :message="letter.message" />
        <UFormField
          name="letterId"
          :label="t('huvela.benefits.continuation.letterId')"
          required
        >
          <UInput
            v-model="state.letterId"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="deliveredOn"
          :label="t('huvela.benefits.continuation.deliveredOn')"
          required
        >
          <UInput
            v-model="state.deliveredOn"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="deliveryReference"
          :label="t('huvela.benefits.continuation.deliveryReference')"
          required
        >
          <UInput
            v-model="state.deliveryReference"
            class="w-full"
          />
        </UFormField>
      </template>
      <UFormField
        name="reason"
        :label="t('huvela.benefits.continuation.reason')"
        required
      >
        <UTextarea
          v-model="state.reason"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="decision.message" />
    </UForm>
  </ImansFormSlideover>
</template>
