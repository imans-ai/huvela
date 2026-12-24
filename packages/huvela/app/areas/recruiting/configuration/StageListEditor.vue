<script setup lang="ts">
/**
 * The ordered stages of a pipeline, edited in place: each stage has a kind (fixed once the stage
 * exists on a running Opening), a name and the business days a Candidacy is expected to stay;
 * stages move up and down with buttons, so the order never needs a pointer. The server checks the
 * pipeline (one application stage, one offer stage last, sourcing only first).
 */
import { computed } from 'vue';
import { STAGE_KINDS, type StageRow } from './types';

const rows = defineModel<StageRow[]>({ required: true });
const { t } = useI18n();

const kindItems = computed(() => STAGE_KINDS.map(value => ({ value, label: t(`huvela.recruiting.configuration.stage_kinds.${value}`) })));

let counter = 0;
function add() {
  counter += 1;
  rows.value = [...rows.value.slice(0, -1), { key: `new-${counter}`, id: null, kind: 'interview', name: '', expectedDays: null }, ...rows.value.slice(-1)];
}

function move(index: number, by: number) {
  const target = index + by;
  if (target < 0 || target >= rows.value.length) return;
  const next = [...rows.value];
  const [row] = next.splice(index, 1);
  if (!row) return;
  next.splice(target, 0, row);
  rows.value = next;
}

function remove(index: number) {
  rows.value = rows.value.filter((_, position) => position !== index);
}

function setDays(row: StageRow, value: string | number | null) {
  const days = value === null || value === '' ? null : Number(value);
  row.expectedDays = days === null || Number.isNaN(days) ? null : days;
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <ol class="flex flex-col gap-3">
      <li
        v-for="(row, index) in rows"
        :key="row.key"
        class="flex flex-col gap-2 rounded-md border border-default p-3"
      >
        <div class="flex flex-col gap-2 @3xl:flex-row @3xl:items-end">
          <UFormField
            :name="`stages.${index}.kind`"
            :label="t('huvela.recruiting.configuration.fields.stage_kind')"
            class="@3xl:w-48"
          >
            <USelect
              v-model="row.kind"
              class="w-full"
              :items="kindItems"
              :disabled="Boolean(row.id)"
            />
          </UFormField>
          <UFormField
            :name="`stages.${index}.name`"
            :label="t('huvela.recruiting.configuration.fields.stage_name')"
            class="flex-1"
            required
          >
            <UInput
              v-model="row.name"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :name="`stages.${index}.expectedDays`"
            :label="t('huvela.recruiting.configuration.fields.expected_days')"
            class="@3xl:w-36"
          >
            <UInput
              :model-value="row.expectedDays == null ? '' : String(row.expectedDays)"
              type="number"
              min="1"
              max="365"
              class="w-full"
              @update:model-value="setDays(row, $event)"
            />
          </UFormField>
        </div>
        <div class="flex flex-wrap gap-2">
          <ImansIconButton
            icon="i-lucide-arrow-up"
            :label="t('huvela.recruiting.configuration.stages.move_up')"
            :disabled="index === 0"
            @click="move(index, -1)"
          />
          <ImansIconButton
            icon="i-lucide-arrow-down"
            :label="t('huvela.recruiting.configuration.stages.move_down')"
            :disabled="index === rows.length - 1"
            @click="move(index, 1)"
          />
          <ImansIconButton
            icon="i-lucide-trash-2"
            :label="t('huvela.recruiting.configuration.stages.remove')"
            @click="remove(index)"
          />
        </div>
      </li>
    </ol>
    <div>
      <UButton
        icon="i-lucide-plus"
        color="neutral"
        variant="outline"
        :label="t('huvela.recruiting.configuration.stages.add')"
        @click="add"
      />
    </div>
  </div>
</template>
