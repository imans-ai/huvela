<script setup lang="ts">
import { FigureMemory, type OfficialFigure, figureCopy as copy } from '../../../areas/insights';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.nav.figures' }],
  permission: 'huvela.insights.view',
});

const { t } = useI18n();
const figures = useHuvelaQuery<OfficialFigure[]>('/api/huvela/ui/insights/figures');
const freeze = useHuvelaCommand<Pick<OfficialFigure, 'code' | 'scope' | 'date'>, { id: string }>('POST', '/api/huvela/ui/insights/figures/freeze');
const selected = shallowRef<OfficialFigure>();
const open = ref(false);
async function save({ code, scope, date }: OfficialFigure) {
  const saved = await freeze.run({ code, scope, date }, { idempotencyKey: crypto.randomUUID() });
  if (saved) await navigateTo(`/huvela/insights/results/${saved.id}`);
}
</script>

<template>
  <ImansPage
    id="huvela-insights-figures"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-scale"
        :title="t('huvela.insights.nav.figures')"
        :description="t(`${copy}.intro`)"
      />
    </template>
    <HuvelaRegion
      :query="figures"
      :empty="{ title: t(`${copy}.empty`), icon: 'i-lucide-scale' }"
    >
      <template #default="{ data }">
        <div class="grid gap-4 @3xl:grid-cols-2">
          <UCard
            v-for="figure in data"
            :key="`${figure.code}:${'id' in figure.scope ? figure.scope.id : 'organization'}`"
          >
            <ImansSectionHeader
              :title="t(`${copy}.labels.${figure.code.replace('.', '_')}`)"
              :description="figure.name"
            />
            <p class="my-3">
              {{ t(`${copy}.states.${figure.memory.status}`) }}
            </p>
            <UButton
              variant="outline"
              @click="selected = figure; open = true"
            >
              {{ t(`${copy}.explain`) }}
            </UButton>
          </UCard>
        </div>
      </template>
    </HuvelaRegion>
    <USlideover
      v-model:open="open"
      :title="t(`${copy}.explain`)"
    >
      <template #body>
        <FigureMemory
          v-if="selected"
          :figure="selected"
        />
      </template>
      <template #footer>
        <UButton
          v-if="selected"
          :loading="freeze.pending"
          @click="save(selected)"
        >
          {{ t(`${copy}.freeze`) }}
        </UButton>
      </template>
    </USlideover>
  </ImansPage>
</template>
