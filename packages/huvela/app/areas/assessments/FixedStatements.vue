<script setup lang="ts">
/**
 * The four fixed statements above every result and every share, then the instrument's own fixed
 * disclaimer. Always shown; there is no way to hide them.
 */
import { computed } from 'vue';
import { type ResultFacts, localized, statementKeys } from './model';

const props = defineProps<{ facts: Pick<ResultFacts, 'notATest' | 'supervised' | 'disclaimer'>; fallbackLocale?: string | null }>();

const { t, locale } = useI18n();
const statements = computed(() => statementKeys(props.facts).map(key => t(`huvela.assessments.statements.${key}`)));
</script>

<template>
  <section
    class="flex flex-col gap-3 rounded-md border border-default bg-elevated p-4"
    :aria-label="t('huvela.assessments.statements.label')"
  >
    <ul class="flex flex-col gap-2">
      <li
        v-for="statement in statements"
        :key="statement"
        class="flex items-start gap-2 text-sm"
      >
        <UIcon
          name="i-lucide-info"
          class="mt-0.5 size-4 shrink-0 text-muted"
          aria-hidden="true"
        />
        <span>{{ statement }}</span>
      </li>
    </ul>
    <p class="text-sm text-muted">
      {{ localized(props.facts.disclaimer, locale, props.fallbackLocale) }}
    </p>
  </section>
</template>
