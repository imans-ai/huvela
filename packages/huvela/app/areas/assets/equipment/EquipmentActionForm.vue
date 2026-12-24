<script setup lang="ts">
/**
 * One equipment action, in a slideover (the Custodian queue, an Asset, My equipment):
 *
 * - `reserve`: picks an available Asset of the line's type for a Provision line.
 * - `deliver`: delivers a Provision line (the reserved Asset, another one, or a quantity) with its
 *   condition, accessories and expected return; the term is generated and asked of the holder.
 * - `waive`: closes a Provision line without delivering it, with a reason.
 * - `return`: records what came back, its condition and notes; a receipt is generated.
 * - `dispatch`: a remote holder records sending an item back, with the tracking reference.
 * - `request`: asks for an item (the person or their manager).
 * - `occurrence`: reports a loss, theft, damage or malfunction.
 * - `resolve`: records how an occurrence ended.
 * - `charge`: refers a possible charge to payroll with the worker's account; never a deduction.
 */
import { computed, ref, watch } from 'vue';
import { ACCEPTED_FILES, fileProblem, toBase64 } from '../../../kernel/documents';
import AssetChoice from './AssetChoice.vue';
import { newIdempotencyKey, useEquipmentCommands } from './queries';
import { CONDITIONS, type Condition, type EquipmentAction, type EquipmentActionTarget, OCCURRENCE_KINDS, OCCURRENCE_OUTCOMES, type OccurrenceKind, type OccurrenceOutcome } from './types';

const props = defineProps<{ action: EquipmentAction; target: EquipmentActionTarget }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'assets-equipment-action';
const formError = ref<string | null>(null);
const assetId = ref('');
const quantity = ref(1);
const byQuantity = ref(false);
const condition = ref<Condition>('good');
const recatalogued = ref(false);
const accessories = ref('');
const expectedReturn = ref('');
const place = ref('');
const reason = ref('');
const notes = ref('');
const tracking = ref('');
const assetTypeId = ref('');
const justification = ref('');
const relationshipId = ref('');
const custodyId = ref('');
const kind = ref<Exclude<OccurrenceKind, 'not_returned' | 'not_received'>>('damage');
const occurredOn = ref('');
const outcome = ref<OccurrenceOutcome>('repair');
const workerAccount = ref('');
const scan = ref<File | null>(null);
const signedOn = ref('');
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  assetId.value = props.target.assetId ?? '';
  quantity.value = props.target.quantity ?? 1;
  condition.value = 'good';
  recatalogued.value = false;
  accessories.value = '';
  expectedReturn.value = '';
  place.value = '';
  reason.value = '';
  notes.value = '';
  tracking.value = '';
  assetTypeId.value = props.target.assetTypeId ?? '';
  justification.value = '';
  relationshipId.value = props.target.relationshipId ?? props.target.relationshipIds?.[0] ?? '';
  custodyId.value = props.target.custodyId ?? props.target.custodies?.[0]?.id ?? '';
  kind.value = props.action === 'occurrence' && !props.target.custodyId ? 'damage' : 'loss';
  occurredOn.value = new Date().toISOString().slice(0, 10);
  outcome.value = 'repair';
  workerAccount.value = '';
  scan.value = null;
  signedOn.value = '';
  formError.value = null;
  idempotencyKey = newIdempotencyKey();
});

const commands = useEquipmentCommands();
const conditionItems = computed(() => CONDITIONS.map(code => ({ value: code, label: t(`huvela.assets.equipment.conditions.${code}`) })));
const kindItems = computed(() => OCCURRENCE_KINDS.filter(code => code !== 'not_returned' && code !== 'not_received').map(code => ({ value: code, label: t(`huvela.assets.equipment.occurrence_kinds.${code}`) })));
const outcomeItems = computed(() => OCCURRENCE_OUTCOMES.map(code => ({ value: code, label: t(`huvela.assets.equipment.outcomes.${code}`) })));
const requestableItems = computed(() => (props.target.requestable ?? []).map(item => ({ value: item.id, label: item.name })));
const custodyItems = computed(() => (props.target.custodies ?? []).map(item => ({ value: item.id, label: item.label })));

const pending = computed(() => Object.values(commands).some(command => command.pending));
const title = computed(() => t(`huvela.assets.equipment.actions.${props.action}_title`));
const submitLabel = computed(() => t(`huvela.assets.equipment.actions.${props.action}_submit`));
const text = (value: string) => value.trim() || null;

async function run(): Promise<{ ok: boolean; message: string | undefined }> {
  const target = props.target;
  if (props.action === 'signed_term') {
    const file = scan.value;
    const problem = fileProblem(file);
    if (problem || !file) return { ok: false, message: t(`huvela.documents.upload.${problem ?? 'no_file'}`) };
    const content = toBase64(new Uint8Array(await file.arrayBuffer()));
    const done = await commands.signedTerm.run({
      deliveryId: target.deliveryId ?? '', file: { name: file.name, content },
      ...(signedOn.value ? { signedOn: signedOn.value } : {}),
    }, target.version === undefined ? { idempotencyKey } : { expectedVersion: target.version, idempotencyKey });
    return { ok: Boolean(done), message: commands.signedTerm.message };
  }
  if (props.action === 'reserve') {
    const done = await commands.reserve.run({ provisionId: target.provisionId ?? '', assetId: assetId.value });
    return { ok: Boolean(done), message: commands.reserve.message };
  }
  if (props.action === 'deliver') {
    const line = !byQuantity.value
      ? { provisionId: target.provisionId ?? null, assetId: assetId.value || null, conditionOut: condition.value, accessories: text(accessories.value), expectedReturn: text(expectedReturn.value) }
      : { provisionId: target.provisionId ?? null, assetTypeId: target.assetTypeId ?? null, quantity: quantity.value, conditionOut: condition.value, accessories: text(accessories.value), expectedReturn: text(expectedReturn.value) };
    const done = await commands.deliver.run({ holder: { kind: 'relationship', relationshipId: target.relationshipId ?? '' }, lines: [line], place: text(place.value) }, { idempotencyKey });
    return { ok: Boolean(done), message: commands.deliver.message };
  }
  if (props.action === 'waive') {
    const done = await commands.waive.run({ provisionId: target.provisionId ?? '', reason: reason.value.trim() });
    return { ok: Boolean(done), message: commands.waive.message };
  }
  if (props.action === 'return') {
    const disposition = recatalogued.value ? { reason: 'recatalogued' } : { condition: condition.value, quantity: quantity.value };
    const done = await commands.recordReturn.run({ custodyId: target.custodyId ?? '', ...disposition, notes: text(notes.value) }, { idempotencyKey });
    return { ok: Boolean(done), message: commands.recordReturn.message };
  }
  if (props.action === 'dispatch') {
    const done = await commands.dispatch.run({ returnDueId: target.returnDueId ?? '', trackingReference: tracking.value.trim() }, target.version !== undefined ? { expectedVersion: target.version } : {});
    return { ok: Boolean(done), message: commands.dispatch.message };
  }
  if (props.action === 'request') {
    const done = await commands.requestItem.run({ relationshipId: relationshipId.value, assetTypeId: assetTypeId.value, quantity: quantity.value, justification: justification.value.trim() }, { idempotencyKey });
    return { ok: Boolean(done), message: commands.requestItem.message };
  }
  if (props.action === 'occurrence') {
    const done = await commands.reportOccurrence.run({ custodyId: custodyId.value, kind: kind.value, occurredOn: occurredOn.value, description: notes.value.trim() }, { idempotencyKey });
    return { ok: Boolean(done), message: commands.reportOccurrence.message };
  }
  if (props.action === 'resolve') {
    const done = await commands.resolveOccurrence.run({ occurrenceId: target.occurrenceId ?? '', outcome: outcome.value, note: text(notes.value) }, target.version !== undefined ? { expectedVersion: target.version } : {});
    return { ok: Boolean(done), message: commands.resolveOccurrence.message };
  }
  const done = await commands.referCharge.run({ occurrenceId: target.occurrenceId ?? '', reason: reason.value.trim(), workerAccount: text(workerAccount.value) }, { idempotencyKey });
  return { ok: Boolean(done), message: commands.referCharge.message };
}

async function onSubmit() {
  const result = await run();
  if (!result.ok) {
    formError.value = result.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="title"
    :form-id="formId"
    :submit-label="submitLabel"
    :loading="pending"
    :dirty="true"
  >
    <template #intro>
      {{ t(`huvela.assets.equipment.actions.${action}_intro`) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <template v-if="action === 'signed_term'">
        <UFormField
          name="scan"
          :label="t('huvela.assets.equipment.actions.signed_term_file')"
          required
        >
          <UFileUpload
            v-model="scan"
            class="w-full"
            :accept="ACCEPTED_FILES"
            layout="list"
            :label="t('huvela.assets.equipment.actions.signed_term_file')"
          />
        </UFormField>
        <UFormField
          name="signedOn"
          :label="t('huvela.assets.equipment.actions.signed_term_date')"
        >
          <UInput
            v-model="signedOn"
            class="w-full"
            type="date"
          />
        </UFormField>
      </template>
      <AssetChoice
        v-if="action === 'reserve' || action === 'deliver'"
        v-model:asset-id="assetId"
        v-model:quantity="quantity"
        v-model:by-quantity="byQuantity"
        :asset-type-id="target.assetTypeId"
        :current-asset-id="target.assetId"
        :quantity-allowed="action === 'deliver'"
      />
      <UFormField
        v-if="action === 'request'"
        name="assetTypeId"
        :label="t('huvela.assets.equipment.fields.asset_type')"
        required
      >
        <USelect
          v-model="assetTypeId"
          class="w-full"
          :items="requestableItems"
        />
      </UFormField>
      <UFormField
        v-if="action === 'request' && (target.relationshipIds?.length ?? 0) > 1"
        name="relationshipId"
        :label="t('huvela.assets.equipment.fields.relationship')"
      >
        <USelect
          v-model="relationshipId"
          class="w-full"
          :items="(target.relationshipIds ?? []).map((id, index) => ({ value: id, label: t('huvela.assets.equipment.form.relationship_n', { n: index + 1 }) }))"
        />
      </UFormField>
      <UCheckbox
        v-if="action === 'return'"
        v-model="recatalogued"
        :label="t('huvela.assets.equipment.return_reasons.recatalogued')"
      />
      <UFormField
        v-if="action === 'request' || (action === 'return' && !recatalogued && (target.quantity ?? 1) > 1)"
        name="quantity"
        :label="t('huvela.assets.equipment.fields.quantity')"
        required
      >
        <UInputNumber
          v-model="quantity"
          class="w-full"
          :min="1"
          :max="action === 'return' ? target.quantity : 20"
        />
      </UFormField>
      <UFormField
        v-if="action === 'deliver' || (action === 'return' && !recatalogued)"
        name="condition"
        :label="t('huvela.assets.equipment.fields.condition')"
        required
      >
        <USelect
          v-model="condition"
          class="w-full"
          :items="conditionItems"
        />
      </UFormField>
      <template v-if="action === 'deliver'">
        <UFormField
          name="accessories"
          :label="t('huvela.assets.equipment.fields.accessories')"
          :hint="t('huvela.assets.equipment.form.optional')"
        >
          <UInput
            v-model="accessories"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="expectedReturn"
          :label="t('huvela.assets.equipment.fields.expected_return')"
          :description="t('huvela.assets.equipment.form.expected_return_help')"
          :hint="t('huvela.assets.equipment.form.optional')"
        >
          <UInput
            v-model="expectedReturn"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="place"
          :label="t('huvela.assets.equipment.fields.place')"
          :hint="t('huvela.assets.equipment.form.optional')"
        >
          <UInput
            v-model="place"
            class="w-full"
          />
        </UFormField>
      </template>
      <template v-if="action === 'occurrence'">
        <UFormField
          v-if="custodyItems.length > 0"
          name="custodyId"
          :label="t('huvela.assets.equipment.fields.item')"
          required
        >
          <USelect
            v-model="custodyId"
            class="w-full"
            :items="custodyItems"
          />
        </UFormField>
        <UFormField
          name="kind"
          :label="t('huvela.assets.equipment.fields.occurrence_kind')"
          required
        >
          <USelect
            v-model="kind"
            class="w-full"
            :items="kindItems"
          />
        </UFormField>
        <UFormField
          name="occurredOn"
          :label="t('huvela.assets.equipment.fields.occurred_on')"
          required
        >
          <UInput
            v-model="occurredOn"
            type="date"
            class="w-full"
          />
        </UFormField>
      </template>
      <UFormField
        v-if="action === 'resolve'"
        name="outcome"
        :label="t('huvela.assets.equipment.fields.outcome')"
        required
      >
        <USelect
          v-model="outcome"
          class="w-full"
          :items="outcomeItems"
        />
      </UFormField>
      <UFormField
        v-if="action === 'dispatch'"
        name="trackingReference"
        :label="t('huvela.assets.equipment.fields.tracking_reference')"
        required
      >
        <UInput
          v-model="tracking"
          class="w-full"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        v-if="action === 'request'"
        name="justification"
        :label="t('huvela.assets.equipment.fields.justification')"
        required
      >
        <UTextarea
          v-model="justification"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UFormField
        v-if="action === 'waive' || action === 'charge'"
        name="reason"
        :label="t('huvela.assets.equipment.fields.reason')"
        required
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <UFormField
        v-if="action === 'charge'"
        name="workerAccount"
        :label="t('huvela.assets.equipment.fields.worker_account')"
        :description="t('huvela.assets.equipment.form.worker_account_help')"
      >
        <UTextarea
          v-model="workerAccount"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UFormField
        v-if="action === 'return' || action === 'occurrence' || action === 'resolve'"
        name="notes"
        :label="action === 'occurrence' ? t('huvela.assets.equipment.fields.description') : t('huvela.assets.equipment.fields.notes')"
        :required="action === 'occurrence'"
      >
        <UTextarea
          v-model="notes"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
