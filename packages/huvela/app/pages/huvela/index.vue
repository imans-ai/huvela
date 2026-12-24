<script setup lang="ts">
/**
 * Home: the cards each module contributes, chosen for the viewer by one server query.
 */
import { ref } from 'vue';
import { behindMore, useHomeCards } from '../../kernel/nav';
import { HuvelaRegion } from '../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.items.home' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const home = useHomeCards();
// On a phone, the cards past the cap wait behind "More".
const expanded = ref(false);
</script>

<template>
  <ImansPage
    id="huvela-home"
    width="wide"
  >
    <HuvelaRegion
      :query="home"
      :empty="{ icon: 'i-lucide-house', title: t('huvela.nav.home.empty.title'), description: t('huvela.nav.home.empty.description') }"
    >
      <template #default="{ data: cards }">
        <div class="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
          <component
            :is="card.component"
            v-for="(card, index) in cards"
            :key="card.id"
            :data="card.data"
            :class="[card.width === 'full' ? '@3xl:col-span-2' : undefined, behindMore(index, expanded) ? 'hidden @3xl:block' : undefined]"
          />
          <UButton
            v-if="cards.some((_, index) => behindMore(index, expanded))"
            class="@3xl:hidden"
            :label="t('huvela.nav.home.more')"
            icon="i-lucide-chevron-down"
            color="neutral"
            variant="outline"
            block
            @click="expanded = true"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
