<script setup lang="ts">
/**
 * One person in a run: the facts each source sent (segments, day counts, context), the Input Lines,
 * the entries with their notes, and the same person's lines in the previous run of the schedule for
 * comparison. Never links to the Person Record for a viewer without `huvela.people.view`.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { useInputLineDescription } from './input-line';
import { useRunPerson } from './queries';
import { elementName } from './types';

const props = defineProps<{ runId: string; relationshipId: string }>();
const { t, locale } = useI18n();
const dates = useTimeFormat();
const describe = useInputLineDescription();
const session = useImansSession();
const person = useRunPerson(() => props.runId, () => props.relationshipId);
</script>

<template>
  <HuvelaRegion
    :query="person"
    :not-found="{ title: t('huvela.payroll.person.not_found') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <header class="flex flex-col gap-1">
          <h1 class="text-xl font-semibold text-highlighted">
            {{ data.personName }}
          </h1>
          <NuxtLink
            v-if="session.can('huvela.people.view')"
            :to="`/huvela/people/${data.personId}`"
            class="text-sm text-primary hover:underline"
          >
            {{ t('huvela.payroll.person.record') }}
          </NuxtLink>
          <NuxtLink
            :to="`/huvela/payroll/runs/${data.runId}`"
            class="text-sm text-primary hover:underline"
          >
            {{ t('huvela.payroll.person.back') }}
          </NuxtLink>
        </header>
        <p
          v-if="data.hidden.length > 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.payroll.inputs.amounts_hidden') }}
        </p>
        <section class="flex flex-col gap-2">
          <h2 class="font-medium">
            {{ t('huvela.payroll.person.lines') }}
          </h2>
          <p
            v-if="data.lines.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.payroll.person.no_lines') }}
          </p>
          <ul class="flex flex-col gap-1">
            <li
              v-for="line in data.lines"
              :key="line.id"
              class="flex flex-col text-sm @3xl:flex-row @3xl:gap-2"
            >
              <span class="font-medium">{{ elementName(line, locale, t) }}</span>
              <span class="text-muted">{{ describe(line) }}</span>
            </li>
          </ul>
        </section>
        <section class="flex flex-col gap-2">
          <h2 class="font-medium">
            {{ t('huvela.payroll.person.facts') }}
          </h2>
          <ul class="flex flex-col gap-1">
            <li
              v-for="fact in data.facts"
              :key="fact.id"
              class="text-sm"
            >
              {{ t(`huvela.payroll.sources_short.${fact.source}`, fact.source) }} · {{ fact.factType }}
              <template v-if="fact.quantity">
                · {{ fact.quantity }} {{ fact.unit ? t(`huvela.payroll.units.${fact.unit}`) : '' }}
              </template>
              <template v-if="fact.from && fact.to">
                · {{ t('huvela.payroll.inputs.segment', { from: dates.date(fact.from), to: dates.date(fact.to) }) }}
              </template>
            </li>
          </ul>
        </section>
        <section
          v-if="data.entries.length > 0"
          class="flex flex-col gap-2"
        >
          <h2 class="font-medium">
            {{ t('huvela.payroll.person.entries') }}
          </h2>
          <ul class="flex flex-col gap-1">
            <li
              v-for="entry in data.entries"
              :key="entry.id"
              class="text-sm"
            >
              {{ entry.quantity ?? '' }} {{ entry.amount ?? '' }}
              <span
                v-if="entry.note"
                class="text-muted"
              > · {{ entry.note }}</span>
            </li>
          </ul>
        </section>
        <section class="flex flex-col gap-2">
          <h2 class="font-medium">
            {{ data.previous ? t('huvela.payroll.person.previous', { period: data.previous.periodKey }) : t('huvela.payroll.person.no_previous') }}
          </h2>
          <ul
            v-if="data.previous"
            class="flex flex-col gap-1"
          >
            <li
              v-for="line in data.previous.lines"
              :key="line.id"
              class="flex flex-col text-sm @3xl:flex-row @3xl:gap-2"
            >
              <span class="font-medium">{{ elementName(line, locale, t) }}</span>
              <span class="text-muted">{{ describe(line) }}</span>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
