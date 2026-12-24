<script setup lang="ts">
/**
 * Edits the Selection Criteria of an Opening: a requirement (met or not, optionally with the months
 * of experience in the same activity it asks for) or something assessed in interviews. The Country
 * Pack checks requirements when they are saved; a refusal names the criterion and the rule.
 */
import { computed, ref, watch } from 'vue';
import { useOpeningCommands } from './queries';
import { CRITERION_KINDS, type CriterionKind, type OpeningDetail } from './types';

interface CriterionRow {
  key: string;
  id: string | null;
  name: string;
  description: string;
  kind: CriterionKind;
  monthsInActivity: number | null;
}

const props = defineProps<{ opening: OpeningDetail }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'recruiting-criteria-form';
const formError = ref<string | null>(null);
const rows = ref<CriterionRow[]>([]);
const commands = useOpeningCommands(() => props.opening.id);
const kindItems = computed(() => CRITERION_KINDS.map(value => ({ value, label: t(`huvela.recruiting.openings.criterion_kinds.${value}`) })));
let counter = 0;

watch(open, (opened) => {
  if (!opened) return;
  rows.value = props.opening.criteria.map(item => ({ key: item.id, id: item.id, name: item.name, description: item.description ?? '', kind: item.kind, monthsInActivity: item.monthsInActivity }));
  formError.value = null;
});

function add() {
  counter += 1;
  rows.value = [...rows.value, { key: `new-${counter}`, id: null, name: '', description: '', kind: 'assessed', monthsInActivity: null }];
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

function setMonths(row: CriterionRow, value: string | number | null) {
  const months = value === null || value === '' ? null : Number(value);
  row.monthsInActivity = months === null || Number.isNaN(months) ? null : months;
}

async function onSubmit() {
  const saved = await commands.criteria.run(
    {
      criteria: rows.value.map(row => ({
        id: row.id,
        name: row.name.trim(),
        description: row.description.trim() || null,
        kind: row.kind,
        monthsInActivity: row.kind === 'requirement' ? row.monthsInActivity : null,
      })),
    },
    { expectedVersion: props.opening.version },
  );
  if (!saved) {
    formError.value = commands.criteria.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.recruiting.openings.criteria.edit_title')"
    :form-id="formId"
    :submit-label="t('huvela.recruiting.openings.form.save')"
    :loading="commands.criteria.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.recruiting.openings.criteria.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <ol class="flex flex-col gap-3">
        <li
          v-for="(row, index) in rows"
          :key="row.key"
          class="flex flex-col gap-2 rounded-md border border-default p-3"
        >
          <UFormField
            :name="`criteria.${index}.name`"
            :label="t('huvela.recruiting.openings.fields.criterion_name')"
            required
          >
            <UInput
              v-model="row.name"
              class="w-full"
            />
          </UFormField>
          <div class="flex flex-col gap-2 @3xl:flex-row">
            <UFormField
              :name="`criteria.${index}.kind`"
              :label="t('huvela.recruiting.openings.fields.criterion_kind')"
              class="flex-1"
            >
              <USelect
                v-model="row.kind"
                class="w-full"
                :items="kindItems"
              />
            </UFormField>
            <UFormField
              v-if="row.kind === 'requirement'"
              :name="`criteria.${index}.monthsInActivity`"
              :label="t('huvela.recruiting.openings.fields.months_in_activity')"
              class="flex-1"
            >
              <UInput
                :model-value="row.monthsInActivity == null ? '' : String(row.monthsInActivity)"
                type="number"
                min="1"
                class="w-full"
                @update:model-value="setMonths(row, $event)"
              />
            </UFormField>
          </div>
          <UFormField
            :name="`criteria.${index}.description`"
            :label="t('huvela.recruiting.openings.fields.criterion_description')"
          >
            <UTextarea
              v-model="row.description"
              class="w-full"
              :rows="2"
            />
          </UFormField>
          <div class="flex flex-wrap gap-2">
            <ImansIconButton
              icon="i-lucide-arrow-up"
              :label="t('huvela.recruiting.openings.criteria.move_up')"
              :disabled="index === 0"
              @click="move(index, -1)"
            />
            <ImansIconButton
              icon="i-lucide-arrow-down"
              :label="t('huvela.recruiting.openings.criteria.move_down')"
              :disabled="index === rows.length - 1"
              @click="move(index, 1)"
            />
            <ImansIconButton
              icon="i-lucide-trash-2"
              :label="t('huvela.recruiting.openings.criteria.remove')"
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
          :label="t('huvela.recruiting.openings.criteria.add')"
          @click="add"
        />
      </div>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
