<script setup lang="ts">
import { useAccess } from '../../kernel/access';
import { HuvelaRegion, HuvelaTable, useHuvelaCommand, useHuvelaQuery } from '../../kernel/screens';
import { api, copy, type Due, type Pick } from './model';
import PaperForm from './PaperForm.vue';
import PickFields from './PickFields.vue';

const props = defineProps<{ relationshipId: string }>();
const { t, te } = useI18n();
const { mayOpen } = useAccess();
const due = useHuvelaQuery<{ lines: Due[]; elsewhere: number }>(`${api}/due`, { query: { relationshipId: props.relationshipId }, isEmpty: r => !r.lines.length && !r.elsewhere });
const record = useHuvelaCommand<{ relationshipId: string; place: string; selections: Pick[] }, { id: string; count: number }>('POST', api);
const draft = ref<Record<string, Pick>>({});
const place = ref('');
const review = ref(false);
const paper = ref(false);
const done = ref<{ id: string; count: number }>();
const submissionKey = ref<string>();
const keyOf = (row: Due) => JSON.stringify([row.source, row.key]);
const selections = computed(() => Object.values(draft.value));
const columns = computed(() => [{ accessorKey: 'label', header: t(`${copy}.counter.item`) }, { accessorKey: 'reason', header: t(`${copy}.counter.reason`) }, { id: 'pick', header: t(`${copy}.counter.pick`) }]);
const ready = computed(() => place.value.trim() && selections.value.length && selections.value.every((pick) => {
  const row = due.data?.lines.find(r => r.key === pick.key && r.source === pick.source);
  if (!row || !Number.isSafeInteger(pick.quantity) || pick.quantity < 1) return false;
  if (row.conditions?.length && !row.conditions.some(item => item.value === pick.condition)) return false;
  const option = row.options.find(r => r.id === pick.optionId);
  return (!row.options.length || Boolean(option)) && (!row.needsGuidance || Boolean(option && pick.guidance?.trim())) && (!option?.sizes?.length || Boolean(pick.size && option.sizes.includes(pick.size)));
}));

function pickLabel(pick: Pick, rows: Due[]) {
  const row = rows.find(item => item.source === pick.source && item.key === pick.key);
  return row?.options.find(option => option.id === pick.optionId)?.label ?? row?.label ?? '';
}

function update(row: Due, value: Pick | undefined) {
  if (value) draft.value[keyOf(row)] = value;
  else {
    const { [keyOf(row)]: _removed, ...remaining } = draft.value;
    draft.value = remaining;
  }
}

async function submit() {
  if (!ready.value) return;
  submissionKey.value ??= crypto.randomUUID();
  const result = await record.run({ relationshipId: props.relationshipId, place: place.value, selections: selections.value }, { idempotencyKey: submissionKey.value });
  if (!result) return;
  done.value = result;
  review.value = false;
  submissionKey.value = undefined;
  draft.value = {};
  await due.refresh();
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <UAlert
      v-if="done"
      color="success"
      icon="i-lucide-package-check"
      :title="t(`${copy}.counter.saved`, done.count)"
      :description="t(`${copy}.counter.saved_help`)"
    />
    <UButton
      v-if="done && mayOpen('huvela.issuance.confirm_on_behalf')"
      variant="outline"
      icon="i-lucide-printer"
      class="self-start"
      @click="paper = true"
    >
      {{ t(`${copy}.paper.title`) }}
    </UButton>
    <PaperForm
      v-if="done && paper"
      :issuance-id="done.id"
      @close="paper = false"
    />
    <HuvelaRegion
      :query="due"
      :empty="{ icon: 'i-lucide-package-check', title: t(`${copy}.counter.nothing_due`) }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <UAlert
            v-if="data.elsewhere"
            icon="i-lucide-signpost"
            color="neutral"
            variant="soft"
            :title="t(`${copy}.counter.elsewhere`, data.elsewhere)"
          />
          <UCard v-if="data.lines.length">
            <ImansSectionHeader
              :title="t(`${copy}.counter.due`)"
              :description="t(`${copy}.counter.due_help`)"
            />
            <HuvelaTable
              :data="data.lines"
              :caption="t(`${copy}.counter.due`)"
            >
              <template #table>
                <UTable
                  :data="data.lines"
                  :columns="columns"
                  :caption="t(`${copy}.counter.due`)"
                >
                  <template #label-cell="{ row }">
                    {{ te(`${copy}.ppe.${row.original.label}`) ? t(`${copy}.ppe.${row.original.label}`) : row.original.label }}
                  </template>
                  <template #reason-cell="{ row }">
                    {{ t(`${copy}.reason.${row.original.reason}`) }}
                  </template>
                  <template #pick-cell="{ row }">
                    <PickFields
                      :row="row.original"
                      :pick="draft[keyOf(row.original)]"
                      @update="update(row.original, $event)"
                    />
                  </template>
                </UTable>
              </template>
              <template #card="{ row }">
                <p class="font-medium">
                  {{ te(`${copy}.ppe.${row.label}`) ? t(`${copy}.ppe.${row.label}`) : row.label }}
                </p>
                <p class="mb-3 text-sm text-muted">
                  {{ t(`${copy}.reason.${row.reason}`) }}
                </p>
                <PickFields
                  :row="row"
                  :pick="draft[keyOf(row)]"
                  @update="update(row, $event)"
                />
              </template>
            </HuvelaTable>
          </UCard>
          <UCard v-if="data.lines.length">
            <div class="flex flex-wrap items-end justify-between gap-4">
              <UFormField
                :label="t(`${copy}.counter.place`)"
                required
              >
                <UInput
                  v-model="place"
                  maxlength="200"
                />
              </UFormField>
              <UButton
                icon="i-lucide-list-checks"
                :disabled="!ready"
                @click="review = true"
              >
                {{ t(`${copy}.counter.review`, selections.length) }}
              </UButton>
            </div>
          </UCard>
          <ImansFormSlideover
            v-model:open="review"
            :title="t(`${copy}.counter.review`, selections.length)"
            form-id="issuance-review"
            :submit-label="t(`${copy}.counter.record`)"
            :loading="record.pending"
          >
            <form
              id="issuance-review"
              class="flex flex-col gap-4"
              @submit.prevent="submit"
            >
              <ImansFormError
                v-if="record.message"
                :message="record.message"
              />
              <p>{{ t(`${copy}.counter.review_help`, { place }) }}</p>
              <ul class="flex flex-col gap-2">
                <li
                  v-for="pick in selections"
                  :key="JSON.stringify([pick.source, pick.key])"
                >
                  {{ pick.quantity }} × {{ pickLabel(pick, data.lines) }}
                  <span v-if="pick.size">({{ pick.size }})</span>
                </li>
              </ul>
            </form>
          </ImansFormSlideover>
        </div>
      </template>
    </HuvelaRegion>
  </div>
</template>
