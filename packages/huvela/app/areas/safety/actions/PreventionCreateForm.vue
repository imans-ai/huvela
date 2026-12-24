<script setup lang="ts">
import { StructurePicker } from '../../../kernel/structure';
import { useHuvelaCommand } from '../../../kernel/screens';
import CorrectionFields from './CorrectionFields.vue';
import { actionOrigins, correctionBody, correctionDraft, references } from './forms';

const props = defineProps<{ record: 'actions' | 'inspections' | 'notices' }>();
const emit = defineEmits<{ saved: [] }>();
const { t } = useI18n();
const key = 'huvela.safetyActions';
const open = ref(false);
const establishmentId = ref('');
const originKind = ref('audit');
const originRef = ref('');
const on = ref('');
const environmentId = ref('');
const documents = ref('');
const authority = ref('');
const noticeKind = ref('notice');
const deadlines = ref([{ on: '' }]);
const corrections = ref([correctionDraft()]);
const newItem = () => ({ label: '', result: 'ok', photos: '', correction: correctionDraft() });
const items = ref([newItem()]);
const command = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', () => `/api/huvela/ui/safety/${props.record}`);
const ready = computed(() => Boolean(establishmentId.value) && (props.record === 'inspections'
  ? items.value.every(item => item.result !== 'not_ok' || Boolean(item.correction.ownerPersonId))
  : corrections.value.every(item => Boolean(item.ownerPersonId))));

function begin() {
  establishmentId.value = '';
  originKind.value = 'audit';
  originRef.value = '';
  on.value = '';
  environmentId.value = '';
  documents.value = '';
  authority.value = '';
  noticeKind.value = 'notice';
  deadlines.value = [{ on: '' }];
  corrections.value = [correctionDraft()];
  items.value = [newItem()];
  open.value = true;
}

async function submit() {
  if (!ready.value) return;
  const correction = corrections.value[0];
  const values = props.record === 'actions' && correction
    ? { ...correctionBody(correction), origin: { kind: originKind.value, ref: originRef.value.trim() } }
    : props.record === 'inspections'
      ? { on: on.value, environmentId: environmentId.value.trim() || undefined, items: items.value.map(({ label, result, photos, correction }) => ({ label, result, photos: references(photos), ...(result === 'not_ok' ? { correction: correctionBody(correction) } : {}) })) }
      : { authority: authority.value, kind: noticeKind.value, receivedOn: on.value, deadlines: deadlines.value.map(entry => entry.on), documents: references(documents.value), corrections: corrections.value.map(correctionBody) };
  if (await command.run({ establishmentId: establishmentId.value, ...values })) {
    open.value = false;
    emit('saved');
  }
}
</script>

<template>
  <UButton
    :label="t(`${key}.create.${record}`)"
    @click="begin"
  />
  <ImansFormSlideover
    v-model:open="open"
    form-id="huvela-safety-prevention-form"
    :title="t(`${key}.create.${record}`)"
    :submit-label="t(`${key}.save`)"
    :loading="command.pending"
  >
    <form
      id="huvela-safety-prevention-form"
      class="grid gap-4"
      @submit.prevent="submit"
    >
      <StructurePicker
        :model-value="establishmentId"
        kind="establishment"
        name="establishment"
        :label="t(`${key}.establishment`)"
        @update:model-value="establishmentId = $event ?? ''"
      />
      <template v-if="record === 'actions'">
        <UFormField :label="t(`${key}.origin`)">
          <USelect
            v-model="originKind"
            :items="actionOrigins.map(value => ({ value, label: t(`${key}.origins.${value}`) }))"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t(`${key}.originRef`)">
          <UInput
            v-model="originRef"
            required
            class="w-full"
          />
        </UFormField>
      </template>
      <template v-else>
        <UFormField :label="t(`${key}.${record === 'inspections' ? 'performedOn' : 'receivedOn'}`)">
          <UInput
            v-model="on"
            type="date"
            required
            class="w-full"
          />
        </UFormField>
      </template>
      <template v-if="record === 'inspections'">
        <UFormField :label="t(`${key}.environmentRef`)">
          <UInput
            v-model="environmentId"
            class="w-full"
          />
        </UFormField>
        <div
          v-for="(item, index) in items"
          :key="index"
          class="grid gap-3"
        >
          <UFormField :label="t(`${key}.item`)">
            <UInput
              v-model="item.label"
              required
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t(`${key}.inspectionResult`)">
            <USelect
              v-model="item.result"
              :items="['ok', 'not_ok', 'not_applicable'].map(value => ({ value, label: t(`${key}.results.${value}`) }))"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t(`${key}.photos`)">
            <UTextarea
              v-model="item.photos"
              class="w-full"
            />
          </UFormField>
          <CorrectionFields
            v-if="item.result === 'not_ok'"
            v-model="item.correction"
          />
          <UButton
            v-if="items.length > 1"
            variant="ghost"
            :label="t(`${key}.remove`)"
            @click="items.splice(index, 1)"
          />
        </div>
        <UButton
          v-if="items.length < 50"
          variant="outline"
          :label="t(`${key}.addItem`)"
          @click="items.push(newItem())"
        />
      </template>
      <template v-if="record === 'notices'">
        <UFormField :label="t(`${key}.authority`)">
          <UInput
            v-model="authority"
            required
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t(`${key}.noticeKind`)">
          <USelect
            v-model="noticeKind"
            :items="['notice', 'fine', 'embargo', 'interdiction'].map(value => ({ value, label: t(`${key}.notices.${value}`) }))"
            class="w-full"
          />
        </UFormField>
        <div
          v-for="(deadline, index) in deadlines"
          :key="index"
          class="grid gap-2"
        >
          <UFormField :label="t(`${key}.dueOn`)">
            <UInput
              v-model="deadline.on"
              type="date"
              required
              class="w-full"
            />
          </UFormField>
          <UButton
            v-if="deadlines.length > 1"
            variant="ghost"
            :label="t(`${key}.remove`)"
            @click="deadlines.splice(index, 1)"
          />
        </div>
        <UButton
          variant="outline"
          :label="t(`${key}.addDeadline`)"
          @click="deadlines.push({ on: '' })"
        />
        <UFormField :label="t(`${key}.evidence`)">
          <UTextarea
            v-model="documents"
            class="w-full"
          />
        </UFormField>
      </template>
      <template v-if="record !== 'inspections'">
        <div
          v-for="(correction, index) in corrections"
          :key="index"
          class="grid gap-2"
        >
          <CorrectionFields
            :model-value="correction"
            @update:model-value="corrections[index] = $event"
          />
          <UButton
            v-if="corrections.length > 1"
            variant="ghost"
            :label="t(`${key}.remove`)"
            @click="corrections.splice(index, 1)"
          />
        </div>
        <UButton
          v-if="record === 'notices'"
          variant="outline"
          :label="t(`${key}.addCorrection`)"
          @click="corrections.push(correctionDraft())"
        />
      </template>
      <p v-if="record !== 'actions'">
        {{ t(`${key}.createsCorrections.${record}`) }}
      </p>
      <ImansFormError :message="command.message" />
    </form>
  </ImansFormSlideover>
</template>
