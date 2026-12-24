<script setup lang="ts">
/**
 * The Documents of a subject, for another area to embed (the Person Record's documents tab): large
 * rows with the name, type, the version in force and the expiry, each opening the page the
 * embedding area gives (`linkTo`). Every state is rendered by `HuvelaRegion`.
 */
import { HuvelaRegion } from '../screens';
import { type DocumentView, documentName, expiryColor, typeLabel } from './forms';
import { type DocumentsSubject, useDocumentsOf } from './queries';

const props = defineProps<{
  subject: DocumentsSubject;
  /** The page a row opens. */
  linkTo: (document: DocumentView) => string;
}>();

const { t } = useI18n();
const format = useImansFormat();
const documents = useDocumentsOf(() => props.subject);
const label = (key: string) => t(key);
</script>

<template>
  <HuvelaRegion
    :query="documents"
    :empty="{ icon: 'i-lucide-folder-open', title: t('huvela.documents.list.empty.title'), description: t('huvela.documents.list.empty.description') }"
  >
    <template #default="{ data: rows }">
      <ul
        role="list"
        class="grid grid-cols-1 gap-3"
      >
        <li
          v-for="row in rows"
          :key="row.id"
        >
          <NuxtLink
            :to="linkTo(row)"
            class="group flex min-h-16 items-center gap-4 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors"
          >
            <UIcon
              name="i-lucide-file-text"
              class="size-6 shrink-0 text-dimmed"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1">
              <span class="block font-heading text-base font-medium text-highlighted">
                {{ documentName(row, label) }}
              </span>
              <span class="mt-1 block text-sm text-muted">
                {{ typeLabel(row.type, label) }} · {{ row.current ? t('huvela.documents.list.version', { number: row.current.number }) : t('huvela.documents.states.draft') }}
              </span>
            </span>
            <UBadge
              v-if="row.expiresOn"
              :label="t(`huvela.documents.expiry.${row.expiry}`, { date: format.date(row.expiresOn) })"
              :color="expiryColor(row.expiry)"
              variant="subtle"
            />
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
</template>
