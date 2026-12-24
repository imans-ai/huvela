<script setup lang="ts">
/**
 * The capability picker of the profile editor: the catalogue in its Manifest groups, a search over
 * each capability's name and code that opens the groups it matches, the "selected / total" counter,
 * an "Only selected" switch, and Select all · Clear overall and per group. Groups holding a
 * selection start open, and open again whenever `openHolding` grows (after a preset). Every control
 * is a native checkbox, switch or button, so the whole picker works from the keyboard; a group's
 * checkbox announces its mixed state.
 */
import { computed, ref, watch } from 'vue';
import { refDebounced } from '@vueuse/core';
import CapabilityGroup from './CapabilityGroup.vue';
import { type Capability, catalogueGroups, groupsHolding, toggleCodes, visibleCapabilities } from './catalogue';

const props = withDefaults(defineProps<{
  capabilities: readonly Capability[];
  disabled?: boolean;
  openHolding?: number;
}>(), { disabled: false, openHolding: 0 });

const selection = defineModel<string[]>({ required: true });

const { t } = useI18n();

const groups = computed(() => catalogueGroups(props.capabilities));
const selected = computed(() => new Set(selection.value));
const total = computed(() => props.capabilities.length);
const selectedCount = computed(() => props.capabilities.filter(capability => selected.value.has(capability.code)).length);

const search = ref('');
const term = refDebounced(search, 200);
const onlySelected = ref(false);
const name = (capability: Capability) => (capability.labelKey ? t(capability.labelKey) : capability.code);
const filter = computed(() => ({ search: term.value, onlySelected: onlySelected.value, selected: selected.value, name }));
const visible = computed(() => new Map(groups.value.map(group => [group.id, visibleCapabilities(group, filter.value)])));
const hasResults = computed(() => [...visible.value.values()].some(items => items.length > 0));

/** While searching or showing only the selection, every group with a result is open. */
const forceOpen = computed(() => term.value.trim() !== '' || onlySelected.value);
const expanded = ref(new Set<string>());
const isExpanded = (id: string) => forceOpen.value || expanded.value.has(id);

function toggleExpanded(id: string): void {
  const next = new Set(expanded.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  expanded.value = next;
}

function openGroupsHolding(): void {
  expanded.value = new Set(groupsHolding(groups.value, selection.value));
}

/** On first load, the groups the profile already holds something in. */
let seeded = false;
watch([groups, selection], ([current, codes]) => {
  if (seeded || current.length === 0 || codes.length === 0) return;
  seeded = true;
  openGroupsHolding();
}, { immediate: true });
watch(() => props.openHolding, openGroupsHolding);

function toggle(code: string, on: boolean): void {
  selection.value = toggleCodes(selection.value, [code], on);
}

function toggleMany(codes: readonly string[], on: boolean): void {
  selection.value = toggleCodes(selection.value, codes, on);
}

function clearFilters(): void {
  if (search.value !== '') search.value = '';
  else onlySelected.value = false;
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-wrap items-center gap-3">
      <UInput
        v-model="search"
        icon="i-lucide-search"
        :placeholder="t('huvela.access.picker.search')"
        :aria-label="t('huvela.access.picker.search')"
        autocomplete="off"
        class="min-w-48 flex-1"
      >
        <template
          v-if="search"
          #trailing
        >
          <ImansIconButton
            icon="i-lucide-x"
            :label="t('huvela.access.picker.clear_search')"
            variant="link"
            @click="search = ''"
          />
        </template>
      </UInput>
      <p
        class="text-sm tabular-nums text-muted"
        aria-live="polite"
      >
        {{ t('huvela.access.picker.counter', { selected: selectedCount, total }) }}
      </p>
    </div>
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <USwitch
        v-model="onlySelected"
        :label="t('huvela.access.picker.only_selected')"
      />
      <div
        v-if="!disabled"
        class="ms-auto flex items-center gap-1"
      >
        <UButton
          :label="t('huvela.access.picker.select_all')"
          color="neutral"
          variant="link"
          :disabled="total === 0 || selectedCount === total"
          @click="toggleMany(capabilities.map(capability => capability.code), true)"
        />
        <span
          class="text-xs text-dimmed"
          aria-hidden="true"
        >·</span>
        <UButton
          :label="t('huvela.access.picker.clear')"
          color="neutral"
          variant="link"
          :disabled="selection.length === 0"
          @click="selection = []"
        />
      </div>
    </div>
    <div
      v-if="hasResults"
      class="border-t border-default"
    >
      <CapabilityGroup
        v-for="group in groups"
        :key="group.id"
        :group="group"
        :visible="visible.get(group.id) ?? []"
        :selected="selected"
        :expanded="isExpanded(group.id)"
        :disabled="disabled"
        @toggle="toggle"
        @toggle-many="toggleMany"
        @toggle-expanded="toggleExpanded(group.id)"
      />
    </div>
    <ImansNoResults
      v-else
      :title="t('huvela.access.picker.no_results.title')"
      :description="onlySelected && !search ? t('huvela.access.picker.no_results.none_selected') : t('huvela.access.picker.no_results.description')"
      :action-label="search ? t('huvela.access.picker.clear_search') : t('huvela.access.picker.show_all')"
      @clear-filters="clearFilters"
    />
  </div>
</template>
