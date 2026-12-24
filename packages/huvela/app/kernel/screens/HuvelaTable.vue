<script setup lang="ts" generic="Row">
/**
 * The layout of a specialist table that stays readable on a phone: the page's own `UTable` (the
 * `table` slot, with its columns and cell slots as usual) from `@3xl` of the container, and below it
 * a list with one block per record, drawn by the `card` slot, so no column hides behind a sideways
 * scroll. Container variants, never viewport ones: the page's width is not the viewport's (see
 * "Lists" in this folder's README).
 *
 * @slot table - The `UTable`.
 * @slot card - One record for the narrow layout: `<template #card="{ row }">`.
 *
 * @example
 * <HuvelaTable :data="rows" :caption="t('…')">
 *   <template #table><UTable :data="rows" :columns="columns" :caption="t('…')">…</UTable></template>
 *   <template #card="{ row }">…</template>
 * </HuvelaTable>
 */
defineProps<{
  data: readonly Row[];
  caption: string;
}>();

defineSlots<{
  table(): unknown;
  card(props: { row: Row }): unknown;
}>();
</script>

<template>
  <div>
    <div class="hidden @3xl:block">
      <slot name="table" />
    </div>
    <ul
      class="flex flex-col @3xl:hidden"
      :aria-label="caption"
    >
      <li
        v-for="(row, index) in data"
        :key="index"
        class="border-b border-default py-3 last:border-b-0"
      >
        <slot
          name="card"
          :row="row"
        />
      </li>
    </ul>
  </div>
</template>
