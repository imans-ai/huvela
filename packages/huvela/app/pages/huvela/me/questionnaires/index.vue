<script setup lang="ts">
/**
 * For me › Questionnaires: the viewer's Questionnaires waiting for an answer. Phone-first: large
 * rows, no table. Each row says how the answers are stored before it is opened.
 */
import { IDENTITY_MODE_ICONS, localized, useMyAdmissions } from '../../../../kernel/questionnaire';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.questionnaire.nav.mine' }],
  permission: 'huvela.self.use',
});

const { t, locale } = useI18n();
const admissions = useMyAdmissions();
</script>

<template>
  <ImansPage
    id="huvela-me-questionnaires"
    width="medium"
  >
    <HuvelaRegion
      :query="admissions"
      :empty="{ icon: 'i-lucide-clipboard-list', title: t('huvela.questionnaire.mine.empty.title'), description: t('huvela.questionnaire.mine.empty.description') }"
    >
      <template #default="{ data: items }">
        <ul
          role="list"
          class="grid grid-cols-1 gap-3"
        >
          <li
            v-for="item in items"
            :key="item.id"
          >
            <NuxtLink
              :to="`/huvela/me/questionnaires/${item.id}`"
              class="group flex min-h-16 items-center gap-4 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors"
            >
              <UIcon
                :name="IDENTITY_MODE_ICONS[item.identityMode]"
                class="size-6 shrink-0 text-dimmed"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block font-heading text-base font-medium text-highlighted">
                  {{ localized(item.title, locale) }}
                </span>
                <span class="mt-1 block text-sm text-muted">
                  {{ t(`huvela.questionnaire.identity_modes.${item.identityMode}`) }} · {{ t('huvela.questionnaire.mine.questions', { count: item.questions }) }}
                </span>
              </span>
              <UIcon
                name="i-lucide-chevron-right"
                class="size-5 shrink-0 text-dimmed"
                aria-hidden="true"
              />
            </NuxtLink>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
