<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaListState } from '../../../kernel/screens';
import BankItemForm from './BankItemForm.vue';
import { type BankItemView, localized } from './model';
import { useBankItems } from './queries';

const { t, locale } = useI18n();
const bank = useBankItems();
const { q, page, pageSize, pageSizes, clear } = useHuvelaListState({ filters: {} });
const open = ref(false);
const selected = ref<BankItemView | null>(null);
const themeLabel = (item: BankItemView) => localized(item.themeName, locale.value) || t(`huvela.climate.surveys.themes.${item.theme}`);
const matches = computed(() => {
  const search = q.value.trim().toLocaleLowerCase(locale.value);
  return (bank.data ?? []).filter(item => [item.key, themeLabel(item), ...Object.values(item.text)].some(text => text.toLocaleLowerCase(locale.value).includes(search)));
});
const rows = computed(() => matches.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value));
function show(item: BankItemView | null) {
  selected.value = item;
  open.value = true;
}
</script>

<template>
  <ImansToolbar v-model:search="q">
    <template #actions>
      <UButton
        icon="i-lucide-plus"
        :label="t('huvela.climate.bank.add')"
        @click="show(null)"
      />
    </template>
  </ImansToolbar>
  <HuvelaRegion
    :query="bank"
    :empty="{ icon: 'i-lucide-library', title: t('huvela.climate.bank.empty'), description: t('huvela.climate.bank.help') }"
  >
    <ImansNoResults
      v-if="matches.length === 0"
      @clear-filters="clear"
    />
    <ul
      v-else
      class="divide-y divide-default"
    >
      <li
        v-for="item in rows"
        :key="item.key"
      >
        <button
          type="button"
          class="flex min-h-16 w-full flex-wrap items-center justify-between gap-2 py-3 text-start"
          @click="show(item)"
        >
          <span class="flex flex-col gap-1">
            <span class="font-medium">{{ localized(item.text, locale) }}</span>
            <span class="text-sm text-muted">{{ themeLabel(item) }} · {{ t('huvela.climate.bank.revision', { number: item.revision }) }}</span>
          </span>
          <UBadge
            variant="subtle"
            :color="item.active ? 'neutral' : 'warning'"
          >
            {{ t(`huvela.climate.bank.${item.active ? item.origin : 'inactive'}`) }}
          </UBadge>
        </button>
      </li>
    </ul>
    <ImansListFooter
      v-model:page="page"
      v-model:page-size="pageSize"
      :page-size-options="[...pageSizes]"
      :total="matches.length"
    />
  </HuvelaRegion>
  <BankItemForm
    v-model:open="open"
    :item="selected"
    :themes="bank.data ?? []"
    @saved="bank.refresh()"
  />
</template>
