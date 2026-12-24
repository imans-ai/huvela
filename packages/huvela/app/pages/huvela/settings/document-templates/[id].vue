<script setup lang="ts">
/**
 * Settings → Document templates → one template: every published version, newest first, with the
 * Merge Fields it names and its text as written. Publishing changes nothing that was published: it
 * adds a version, which generation uses from then on.
 */
import { ref } from 'vue';
import { TemplateForm, useTemplate } from '../../../../kernel/documents';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' },
    { labelKey: 'huvela.acceptance.nav.templates', to: '/huvela/settings/document-templates' },
    { labelKey: 'huvela.acceptance.template.breadcrumb', dynamic: true },
  ],
  permission: 'huvela.templates.manage',
});

const { t } = useI18n();
const format = useImansFormat();
const route = useRoute();
const template = useTemplate(() => String(route.params.id));
const formOpen = ref(false);
</script>

<template>
  <ImansPage
    id="huvela-document-template"
    width="wide"
    :title="template.data?.name"
  >
    <HuvelaRegion
      :query="template"
      :not-found="{ icon: 'i-lucide-file-code', title: t('huvela.acceptance.template.not_found.title'), description: t('huvela.acceptance.template.not_found.description'), actionLabel: t('huvela.acceptance.template.back'), actionTo: '/huvela/settings/document-templates' }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <div class="flex flex-wrap items-center gap-3">
            <p class="flex-1 text-sm text-muted">
              {{ t('huvela.acceptance.template.summary', { code: data.code, count: data.versionCount }) }}
            </p>
            <UButton
              :label="t('huvela.acceptance.template.new_version')"
              icon="i-lucide-file-plus"
              color="primary"
              @click="formOpen = true"
            />
          </div>
          <ul
            role="list"
            class="grid grid-cols-1 gap-3"
          >
            <li
              v-for="version in data.versions"
              :key="version.id"
              class="flex flex-col gap-3 rounded-md border border-default bg-default p-4"
            >
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-medium text-highlighted">
                  {{ t('huvela.acceptance.templates.version', { number: version.number }) }}
                </span>
                <UBadge
                  v-if="data.current && data.current.id === version.id"
                  :label="t('huvela.acceptance.template.in_use')"
                  color="success"
                  variant="subtle"
                />
                <span class="text-sm text-muted">
                  {{ version.title }} · {{ format.date(version.publishedAt) }}
                </span>
              </div>
              <pre class="whitespace-pre-wrap break-words rounded-md bg-elevated p-3 text-sm">{{ version.body }}</pre>
              <p
                v-if="version.fields.length > 0"
                class="text-sm text-muted"
              >
                {{ t('huvela.acceptance.template.fields', { fields: version.fields.join(', ') }) }}
              </p>
            </li>
          </ul>
        </div>
        <TemplateForm
          v-model:open="formOpen"
          :template="data"
          @saved="template.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
