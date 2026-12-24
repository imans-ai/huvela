<script setup lang="ts">
/**
 * One collapsible group of the capability picker: a tri-state checkbox for the whole group, a
 * button that opens it (chevron, icon, name), the "selected / total" counter, and once open, Select
 * all · Clear for the group and one checkbox row per capability with its name, description and code.
 * Hairline-separated rows, no card, so it sits inside a form section. The chevron turns only when
 * motion is allowed; the body opens without animation.
 */
import { computed, useId } from 'vue';
import { type Capability, type CapabilityGroup, groupLabelKey, groupState } from './catalogue';

const props = withDefaults(defineProps<{
  group: CapabilityGroup;
  /** What the current search and "only selected" leave of the group. */
  visible: readonly Capability[];
  selected: ReadonlySet<string>;
  expanded: boolean;
  disabled?: boolean;
}>(), { disabled: false });

const emit = defineEmits<{
  toggle: [code: string, on: boolean];
  toggleMany: [codes: readonly string[], on: boolean];
  toggleExpanded: [];
}>();

const { t, te } = useI18n();
const panelId = useId();

const codes = computed(() => props.group.capabilities.map(capability => capability.code));
const count = computed(() => codes.value.filter(code => props.selected.has(code)).length);
const state = computed(() => groupState(codes.value, props.selected));
const label = computed(() => (te(groupLabelKey(props.group.id)) ? t(groupLabelKey(props.group.id)) : t(groupLabelKey('other'))));

const name = (capability: Capability) => (capability.labelKey ? t(capability.labelKey) : capability.code);
const rowId = (capability: Capability) => `${panelId}-${capability.code.replaceAll('.', '-')}`;
</script>

<template>
  <div
    v-if="visible.length > 0"
    class="border-b border-default last:border-b-0"
  >
    <div class="flex min-h-11 items-center gap-3 py-2">
      <UCheckbox
        :model-value="state"
        :disabled="disabled"
        :aria-label="t('huvela.access.picker.select_group', { group: label })"
        @update:model-value="emit('toggleMany', codes, state !== true)"
      />
      <button
        type="button"
        class="flex min-w-0 flex-1 items-center gap-2 rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        :aria-expanded="expanded"
        :aria-controls="panelId"
        @click="emit('toggleExpanded')"
      >
        <UIcon
          name="i-lucide-chevron-right"
          class="size-4 shrink-0 text-dimmed motion-safe:transition-transform motion-safe:duration-150"
          :class="expanded ? 'rotate-90' : ''"
        />
        <UIcon
          :name="group.icon"
          class="size-4 shrink-0 text-dimmed"
        />
        <span class="truncate text-sm font-medium text-highlighted">{{ label }}</span>
      </button>
      <span
        class="shrink-0 text-xs tabular-nums"
        :class="count > 0 ? 'font-medium text-primary' : 'text-dimmed'"
        :aria-label="t('huvela.access.picker.group_count', { selected: count, total: codes.length })"
      >
        {{ count }}/{{ codes.length }}
      </span>
    </div>
    <div
      v-show="expanded"
      :id="panelId"
      class="flex flex-col gap-2 pb-3 ps-7"
    >
      <div
        v-if="!disabled"
        class="flex items-center gap-1"
      >
        <UButton
          :label="t('huvela.access.picker.select_all')"
          :aria-label="t('huvela.access.picker.select_all_group', { group: label })"
          color="neutral"
          variant="link"
          :disabled="count === codes.length"
          @click="emit('toggleMany', codes, true)"
        />
        <span
          class="text-xs text-dimmed"
          aria-hidden="true"
        >·</span>
        <UButton
          :label="t('huvela.access.picker.clear')"
          :aria-label="t('huvela.access.picker.clear_group', { group: label })"
          color="neutral"
          variant="link"
          :disabled="count === 0"
          @click="emit('toggleMany', codes, false)"
        />
      </div>
      <ul class="flex flex-col gap-1">
        <li
          v-for="capability in visible"
          :key="capability.code"
          class="-mx-2 flex items-start gap-3 rounded-md px-2 py-2 hover:bg-elevated motion-safe:transition-colors"
        >
          <UCheckbox
            :id="rowId(capability)"
            :model-value="selected.has(capability.code)"
            :disabled="disabled"
            class="mt-0.5"
            @update:model-value="(value: boolean | 'indeterminate') => emit('toggle', capability.code, value === true)"
          />
          <div class="flex min-w-0 flex-1 flex-col gap-0.5">
            <label
              :for="rowId(capability)"
              class="cursor-pointer text-sm text-highlighted"
            >{{ name(capability) }}</label>
            <p
              v-if="capability.descriptionKey"
              class="text-xs text-muted"
            >
              {{ t(capability.descriptionKey) }}
            </p>
            <p class="text-xs text-dimmed">
              {{ t('huvela.access.picker.code', { code: capability.code }) }}
            </p>
          </div>
          <UBadge
            v-if="capability.grantOnly"
            :label="t('huvela.access.picker.grant_only')"
            color="neutral"
            variant="subtle"
            class="shrink-0"
          />
        </li>
      </ul>
    </div>
  </div>
</template>
