<script setup lang="ts">
/**
 * The reading pane of an item the viewer already acted on: what it was, what they decided and when,
 * for whom, and a link to the owner's page, where its record is kept.
 */
import { useTimeFormat } from '../time';
import { type InboxHistoryItem, KIND_ICONS, OUTCOME_LOOK, itemContext, itemTitle } from './forms';

defineProps<{ item: InboxHistoryItem; headingId?: string }>();

const { t } = useI18n();
const format = useTimeFormat();
const translate = (key: string, params?: Record<string, unknown>) => (params ? t(key, params) : t(key));
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex min-w-0 items-start gap-3">
        <UIcon
          :name="KIND_ICONS[item.kind]"
          class="mt-1 size-5 shrink-0 text-muted"
          aria-hidden="true"
        />
        <div class="flex min-w-0 flex-col gap-1">
          <h2
            :id="headingId"
            class="font-heading text-lg font-medium text-highlighted"
          >
            {{ itemTitle(item, translate) }}
          </h2>
          <p class="text-sm text-muted">
            {{ itemContext(item, translate) }}
          </p>
        </div>
      </div>
      <UBadge
        :label="t(`huvela.inbox.outcomes.${item.outcome}`)"
        :color="OUTCOME_LOOK[item.outcome].color"
        :icon="OUTCOME_LOOK[item.outcome].icon"
        variant="subtle"
      />
    </header>
    <UCard>
      <div class="flex flex-col gap-4">
        <dl class="grid grid-cols-1 gap-3 text-sm @md:grid-cols-2">
          <div class="flex flex-col gap-1">
            <dt class="text-muted">
              {{ t('huvela.inbox.pane.decided_at') }}
            </dt>
            <dd>
              <time :datetime="item.decidedAt">{{ format.instant(item.decidedAt) }}</time>
            </dd>
          </div>
          <div
            v-if="item.onBehalfOf"
            class="flex flex-col gap-1"
          >
            <dt class="text-muted">
              {{ t('huvela.inbox.pane.for') }}
            </dt>
            <dd>{{ t('huvela.inbox.on_behalf_of', { name: item.onBehalfOf }) }}</dd>
          </div>
        </dl>
        <div v-if="item.link">
          <UButton
            :label="t('huvela.inbox.pane.full_page')"
            :to="item.link"
            icon="i-lucide-external-link"
            color="neutral"
            variant="outline"
            class="min-h-12 justify-center"
          />
        </div>
      </div>
    </UCard>
  </div>
</template>
