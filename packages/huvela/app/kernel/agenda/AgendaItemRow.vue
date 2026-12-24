<script setup lang="ts">
/**
 * One item of the DP calendar as a large row that reads on a phone: its title (or "restricted item"),
 * due day, timing, Legal Entity, family and responsible; the rule that sets the date with its source
 * and what could not be confirmed; the owner's evidence or the mark; and, for an item the agenda may
 * mark, the actions. A restricted item shows only its date and Legal Entity.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../time';
import { type AgendaItemView, holderText, isReference, itemTitle, markText, timingBadge } from './types';

const props = defineProps<{ item: AgendaItemView }>();
const emit = defineEmits<{ mark: [item: AgendaItemView]; unmark: [item: AgendaItemView] }>();

const { t } = useI18n();
const format = useTimeFormat();
const badge = computed(() => timingBadge(props.item.timing, props.item.mark ? 'mark' : 'owner'));
const reference = computed(() => isReference(props.item));
const title = computed(() => itemTitle(props.item, t));
const responsible = computed(() => holderText(props.item.responsible.holder, props.item.responsible.personName, t));
</script>

<template>
  <article class="flex flex-col gap-2 py-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex min-w-0 flex-col gap-1">
        <h3 class="font-heading text-base font-medium text-highlighted">
          <NuxtLink
            v-if="item.link"
            :to="item.link"
            class="hover:underline"
          >
            {{ title }}
          </NuxtLink>
          <span v-else>{{ title }}</span>
        </h3>
        <p class="text-sm text-muted">
          {{ t('huvela.agenda.item.due', { date: format.date(item.due) }) }} · {{ item.legalEntityName }} · {{ t(item.familyLabelKey) }}
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UBadge
          :label="t(`huvela.agenda.timing.${badge.key}`)"
          :color="badge.color"
          :icon="badge.icon"
          variant="subtle"
        />
        <UBadge
          v-if="item.statutory"
          :label="t('huvela.agenda.item.statutory')"
          color="neutral"
          variant="outline"
        />
        <UBadge
          v-if="reference"
          :label="t('huvela.agenda.item.reference')"
          icon="i-lucide-book-open"
          color="neutral"
          variant="outline"
        />
      </div>
    </div>
    <template v-if="!item.restricted">
      <p
        v-if="item.explanation"
        class="text-sm"
      >
        {{ t(item.explanation.ruleKey, item.explanation.params ?? {}) }}
        <span
          v-if="item.explanation.shiftedFrom"
          class="text-muted"
        >
          {{ t('huvela.agenda.item.shifted', { date: format.date(item.explanation.shiftedFrom) }) }}
        </span>
      </p>
      <p
        v-if="item.explanation?.citation"
        class="text-xs text-muted"
      >
        {{ t('huvela.agenda.item.source', { source: item.explanation.citation }) }}
      </p>
      <UAlert
        v-if="item.explanation?.unconfirmed"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="t('huvela.agenda.item.unconfirmed_title')"
        :description="item.explanation.unconfirmed"
      />
      <p
        v-if="item.evidence"
        class="text-sm"
      >
        {{ t('huvela.agenda.item.evidence') }}
        <NuxtLink
          v-if="item.evidence.link"
          :to="item.evidence.link"
          class="hover:underline"
        >
          {{ item.evidence.label.startsWith('huvela.') ? t(item.evidence.label) : item.evidence.label }}
        </NuxtLink>
        <span v-else>{{ item.evidence.label.startsWith('huvela.') ? t(item.evidence.label) : item.evidence.label }}</span>
      </p>
      <p
        v-if="item.mark"
        class="text-sm"
      >
        {{ markText(item.mark, t) }}
        <a
          v-if="item.mark.evidence?.kind === 'link'"
          :href="item.mark.evidence.url"
          target="_blank"
          rel="noopener noreferrer"
          class="hover:underline"
        >{{ item.mark.evidence.label }}</a>
      </p>
      <p
        v-if="item.history"
        class="text-xs text-muted"
      >
        {{ t('huvela.agenda.item.history', { mark: markText(item.history, t) }) }}
      </p>
    </template>
    <p
      v-else
      class="text-sm text-muted"
    >
      {{ t('huvela.agenda.item.restricted_help') }}
    </p>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p
        class="text-sm"
        :class="item.responsible.nobodyInHuvela ? 'text-warning' : 'text-muted'"
      >
        {{ t('huvela.agenda.item.responsible', { who: responsible }) }}
      </p>
      <div
        v-if="item.markable"
        class="flex flex-wrap gap-2"
      >
        <UButton
          v-if="!item.mark"
          :label="t('huvela.agenda.marks.action')"
          icon="i-lucide-check"
          color="neutral"
          variant="outline"
          @click="emit('mark', item)"
        />
        <UButton
          v-else
          :label="t('huvela.agenda.marks.reopen')"
          icon="i-lucide-rotate-ccw"
          color="neutral"
          variant="ghost"
          @click="emit('unmark', item)"
        />
      </div>
    </div>
  </article>
</template>
