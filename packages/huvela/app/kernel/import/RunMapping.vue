<script setup lang="ts">
/**
 * The Map step of a run: for each uploaded file, the sheet it feeds and a `MappingBoard` joining
 * its headers to the sheet's columns. Choosing a sheet connects the headers that match a column's
 * code or localised name (`autoMatch`); dragging and the selects change the draft. A missing
 * required column is a blocker with its name. Nothing is saved until "Save mapping" runs the
 * mapping command with the run's version, which drops an earlier validation, as the server says.
 */
import { computed, ref, watch } from 'vue';
import { assignColumn, autoMatch, mappingChanged, missingRequired } from './flow';
import type { RunView, SheetTemplate } from './forms';
import MappingBoard from './MappingBoard.vue';
import { useMapColumns } from './queries';

const props = defineProps<{ run: RunView; sheets: readonly SheetTemplate[] }>();
const emit = defineEmits<{ saved: [run: RunView]; dirty: [dirty: boolean] }>();

interface DraftFile {
  sheet: string | null;
  columns: (string | null)[];
}

const { t, locale } = useI18n();
const toast = useToast();
const map = useMapColumns(() => props.run.id);

/** The select's value for "no sheet": a select item cannot carry an empty value. */
const NONE = '__none__';

const saved = computed<DraftFile[]>(() => props.run.files.map(file => ({ sheet: file.sheet, columns: [...file.columns] })));
const draft = ref<DraftFile[]>([]);
watch(() => [props.run.id, props.run.version], () => {
  draft.value = saved.value.map(file => ({ sheet: file.sheet, columns: [...file.columns] }));
}, { immediate: true });

const dirty = computed(() => mappingChanged(saved.value, draft.value));
watch(dirty, value => emit('dirty', value), { immediate: true });

const locked = computed(() => !props.run.can.map || map.pending);

const sheetItems = computed(() => [
  { value: NONE, label: t('huvela.import.mapping.no_sheet') },
  ...props.sheets.filter(sheet => sheet.modes.includes(props.run.mode)).map(sheet => ({ value: sheet.code, label: t(sheet.labelKey) })),
]);

const sheetOf = (code: string | null): SheetTemplate | undefined => props.sheets.find(sheet => sheet.code === code);

function chooseSheet(index: number, value: unknown) {
  const code = typeof value === 'string' && value !== NONE ? value : null;
  const header = props.run.files[index]?.header ?? [];
  const sheet = sheetOf(code);
  const columns = sheet ? autoMatch(header, sheet.columns.map(column => ({ code: column.code, label: t(column.headerKey) })), locale.value) : header.map(() => null);
  draft.value = draft.value.map((file, position) => (position === index ? { sheet: code, columns } : file));
}

function connect(index: number, header: number, column: string | null) {
  draft.value = draft.value.map((file, position) => (position === index ? { ...file, columns: assignColumn(file.columns, header, column) } : file));
}

/** What still blocks a file: no sheet, or the required columns no header feeds, by name. */
function blockers(index: number): string[] {
  const file = draft.value[index];
  if (!file) return [];
  const sheet = sheetOf(file.sheet);
  if (!sheet) return [t('huvela.import.mapping.problems.no_sheet')];
  if (!sheet.modes.includes(props.run.mode)) return [t('huvela.import.mapping.problems.mode_not_accepted')];
  return missingRequired(file.columns, sheet.columns).map((code) => {
    const column = sheet.columns.find(item => item.code === code);
    return t('huvela.import.mapping.problems.required_unmapped', { column: column ? t(column.headerKey) : code });
  });
}

/** Each file with its draft, the sheet the draft names and what blocks it. */
const boards = computed(() => props.run.files.map((file, index) => ({
  file,
  index,
  columns: draft.value[index]?.columns ?? [],
  sheetCode: draft.value[index]?.sheet ?? null,
  sheet: sheetOf(draft.value[index]?.sheet ?? null),
  blockers: blockers(index),
})));

function discard() {
  draft.value = saved.value.map(file => ({ sheet: file.sheet, columns: [...file.columns] }));
}

async function save() {
  const result = await map.run({ files: draft.value.map(file => ({ sheet: file.sheet, columns: [...file.columns] })) }, { expectedVersion: props.run.version });
  if (!result) {
    toast.add({ title: map.message ?? '', color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.import.mapping.saved'), color: 'success', icon: 'i-lucide-check' });
  emit('saved', result);
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <UCard
      v-for="item in boards"
      :key="`${item.index}-${item.file.name}`"
    >
      <ImansSectionHeader
        :title="item.file.name"
        :description="t('huvela.import.mapping.file_summary', { count: item.file.rowCount, encoding: item.file.encoding })"
        :level="3"
      />
      <div class="mt-4 flex flex-col gap-4">
        <UFormField
          :name="`sheet-${item.index}`"
          :label="t('huvela.import.mapping.sheet')"
          :description="t('huvela.import.mapping.sheet_help')"
        >
          <USelect
            :model-value="item.sheetCode ?? NONE"
            class="w-full @3xl:w-96"
            :items="sheetItems"
            :disabled="locked"
            @update:model-value="(value) => chooseSheet(item.index, value)"
          />
        </UFormField>
        <UAlert
          v-if="item.blockers.length > 0"
          color="error"
          variant="subtle"
          icon="i-lucide-octagon-alert"
          role="status"
          :title="t('huvela.import.mapping.blocked')"
        >
          <template #description>
            <ul class="flex flex-col gap-1">
              <li
                v-for="text in item.blockers"
                :key="text"
              >
                {{ text }}
              </li>
            </ul>
          </template>
        </UAlert>
        <MappingBoard
          v-if="item.sheet"
          :header="item.file.header"
          :samples="item.file.samples ?? null"
          :columns="item.columns"
          :sheet="item.sheet"
          :disabled="locked"
          @connect="(header, column) => connect(item.index, header, column)"
        />
      </div>
    </UCard>
    <div
      v-if="run.can.map"
      class="flex flex-wrap items-center justify-end gap-2"
    >
      <span
        v-if="dirty"
        class="flex items-center gap-1 text-sm text-muted"
        role="status"
      >
        <UIcon
          name="i-lucide-pencil-line"
          class="size-4"
          aria-hidden="true"
        />
        {{ t('huvela.import.mapping.unsaved') }}
      </span>
      <UButton
        v-if="dirty"
        :label="t('huvela.import.mapping.discard')"
        color="neutral"
        variant="ghost"
        :disabled="map.pending"
        @click="discard"
      />
      <UButton
        :label="t('huvela.import.mapping.save')"
        icon="i-lucide-save"
        :color="dirty ? 'primary' : 'neutral'"
        :variant="dirty ? 'solid' : 'outline'"
        :disabled="!dirty"
        :loading="map.pending"
        @click="save"
      />
    </div>
  </div>
</template>
