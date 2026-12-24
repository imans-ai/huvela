<script setup lang="ts">
/**
 * Reply Templates (`/huvela/services/templates`): a Desk's ready texts per data locale, written by
 * its leads and agents (not by the settings Permission). Pick one of the Desks the viewer answers;
 * its templates are a table from `@3xl` and one block per template below; a row opens its editor in
 * a slideover. Retired templates stay listed, marked, and are no longer offered in the composer.
 */
import { computed, ref } from 'vue';
import { type ReplyTemplateView, ReplyTemplateForm, useReplyTemplates } from '../../../areas/services';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.services.nav.desk', to: '/huvela/services' }, { labelKey: 'huvela.services.worklist.templates.page' }],
  permission: 'huvela.services.handle',
});

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const KEY = 'huvela.services.worklist.templates';
const deskKey = computed<string | null>({
  get: () => (typeof route.query.desk === 'string' && route.query.desk !== '' ? route.query.desk : null),
  set: value => router.replace({ query: { ...route.query, desk: value ?? undefined } }),
});
const templates = useReplyTemplates(deskKey);
const chosenDesk = computed<string>({
  get: () => templates.data?.deskKey ?? '',
  set: (value) => {
    deskKey.value = value === '' ? null : value;
  },
});
const deskItems = computed(() => (templates.data?.desks ?? []).map(desk => ({ value: desk.key, label: desk.name })));
const formOpen = ref(false);
const editing = ref<ReplyTemplateView | null>(null);
const columns = computed(() => [
  { accessorKey: 'title', header: t(`${KEY}.title_field`) },
  { accessorKey: 'locale', header: t(`${KEY}.locale`) },
  { accessorKey: 'body', header: t(`${KEY}.body`) },
]);

function edit(template: ReplyTemplateView | null) {
  editing.value = template;
  formOpen.value = true;
}

const excerpt = (body: string) => (body.length > 120 ? `${body.slice(0, 117)}…` : body);
</script>

<template>
  <ImansPage
    id="huvela-services-templates"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-text-quote"
        :title="t(`${KEY}.page`)"
        :description="t(`${KEY}.description`)"
      />
    </template>
    <HuvelaRegion :query="templates">
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <p
            v-if="data.desks.length === 0"
            class="text-sm text-muted"
          >
            {{ t(`${KEY}.no_desk`) }}
          </p>
          <template v-else>
            <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-end @3xl:justify-between">
              <UFormField
                name="desk"
                :label="t(`${KEY}.desk`)"
              >
                <USelect
                  v-model="chosenDesk"
                  class="w-full @3xl:w-72"
                  :items="deskItems"
                />
              </UFormField>
              <UButton
                icon="i-lucide-plus"
                :label="t(`${KEY}.add`)"
                @click="edit(null)"
              />
            </div>
            <p
              v-if="data.items.length === 0"
              class="text-sm text-muted"
            >
              {{ t(`${KEY}.empty`) }}
            </p>
            <HuvelaTable
              v-else
              :data="data.items"
              :caption="t(`${KEY}.page`)"
            >
              <template #table>
                <UTable
                  :data="[...data.items]"
                  :columns="columns"
                  :caption="t(`${KEY}.page`)"
                  :on-select="(_event: Event, row: { original: ReplyTemplateView }) => edit(row.original)"
                >
                  <template #title-cell="{ row }">
                    <span class="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        class="rounded-md text-start font-medium text-highlighted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        @click.stop="edit(row.original)"
                      >
                        {{ row.original.title }}
                      </button>
                      <UBadge
                        v-if="row.original.retired"
                        color="neutral"
                        variant="outline"
                        :label="t(`${KEY}.retired_badge`)"
                      />
                    </span>
                  </template>
                  <template #locale-cell="{ row }">
                    {{ t(`${KEY}.locales.${row.original.locale}`) }}
                  </template>
                  <template #body-cell="{ row }">
                    <span class="text-muted">{{ excerpt(row.original.body) }}</span>
                  </template>
                </UTable>
              </template>
              <template #card="{ row }">
                <button
                  type="button"
                  class="flex min-h-16 w-full flex-col gap-1 py-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  @click="edit(row)"
                >
                  <span class="font-medium text-highlighted">{{ row.title }}</span>
                  <span class="text-sm text-muted">
                    {{ t(`${KEY}.locales.${row.locale}`) }}<template v-if="row.retired"> · {{ t(`${KEY}.retired_badge`) }}</template>
                  </span>
                  <span class="text-sm">{{ excerpt(row.body) }}</span>
                </button>
              </template>
            </HuvelaTable>
          </template>
        </div>
        <ReplyTemplateForm
          v-if="data.deskKey"
          v-model:open="formOpen"
          :desk-key="data.deskKey"
          :template="editing"
          @saved="templates.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
