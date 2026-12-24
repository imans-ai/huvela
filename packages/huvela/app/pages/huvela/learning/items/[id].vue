<script setup lang="ts">
import { useAccess } from '../../../../kernel/access';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.overview', to: '/huvela/learning' }, { labelKey: 'huvela.learning.nav.catalogue', to: '/huvela/learning/catalogue' }, { labelKey: 'huvela.learning.breadcrumbs.item' }],
  permission: 'huvela.learning.view',
});

const { t } = useI18n();
const route = useRoute();
const id = computed(() => String(route.params.id));
const query = useHuvelaQuery<{ version: number; draft: { title: string; programme: string } | null; versions: { id: string; number: number; definition: { title: string; programme: string } | null }[] }>('/api/huvela/ui/learning/items', { query: () => ({ itemId: id.value }) });
const publish = useHuvelaCommand<{ itemId: string }, unknown>('POST', '/api/huvela/ui/learning/publish');
const access = useAccess();

async function publishDraft(version: number) {
  if (await publish.run({ itemId: id.value }, { expectedVersion: version })) await query.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-learning-items-id"
    width="full"
  >
    <HuvelaRegion :query="query">
      <template #default="{ data }">
        <section
          v-if="data.draft"
          class="space-y-2"
        >
          <h2>{{ data.draft.title }}</h2>
          <p>{{ data.draft.programme }}</p>
          <UButton
            v-if="access.mayUse('huvela.learning.manage')"
            @click="publishDraft(data.version)"
          >
            {{ t('huvela.learning.screen.publish') }}
          </UButton>
          <p
            v-if="publish.message"
            role="alert"
          >
            {{ publish.message }}
          </p>
        </section>
        <ul class="divide-y divide-default">
          <li
            v-for="version in data.versions"
            :key="version.id"
            class="py-4"
          >
            <h2>{{ version.definition?.title ?? t('huvela.learning.screen.discreet') }}</h2>
            <p>{{ t('huvela.learning.screen.version', { number: version.number }) }}</p>
            <p>{{ version.definition?.programme }}</p>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
