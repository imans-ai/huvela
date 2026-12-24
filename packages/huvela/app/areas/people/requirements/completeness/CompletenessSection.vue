<script setup lang="ts">
/**
 * What is missing for the confirmation of the relationship shown on the Employment tab: the same
 * requirement set the confirmation checks, so a finding that blocks here is what refuses the
 * confirmation. Props as every Employment section.
 *
 * For HR: the Requirement Exemptions in force for the confirmation, each with its reason and
 * follow-up date and a way to lift it, and an action to exempt one of the findings shown, with a
 * reason and a follow-up date.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import CompletenessList from './CompletenessList.vue';
import ExemptionForm from './ExemptionForm.vue';
import { useCompleteness } from './queries';
import { type Exemption, isExemptable } from './types';

const props = defineProps<{ personId: string; relationshipId: string }>();

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const KEY = 'huvela.people.requirements_completeness';
const PURPOSE = 'confirmation';
const today = new Date().toISOString().slice(0, 10);
const completeness = useCompleteness(() => props.personId);
const relationship = computed(() => completeness.data?.relationships.find(item => item.relationshipId === props.relationshipId) ?? null);
const mayExempt = computed(() => session.can('huvela.people.manage') && completeness.data?.self === false);
const exemptable = computed(() => (relationship.value?.findings ?? []).filter(isExemptable));

const formOpen = ref(false);
const mode = ref<'exempt' | 'lift'>('exempt');
const chosen = ref<Exemption | null>(null);

function openExempt() {
  mode.value = 'exempt';
  chosen.value = null;
  formOpen.value = true;
}

function openLift(exemption: Exemption) {
  mode.value = 'lift';
  chosen.value = exemption;
  formOpen.value = true;
}

const nameOf = (exemption: Exemption) => {
  if (!exemption.labelKey) return t(`${KEY}.exemptions.no_longer_missing`);
  const text = t(exemption.labelKey);
  return text === exemption.labelKey ? exemption.requirementKey : text;
};
</script>

<template>
  <section class="flex flex-col gap-3">
    <h3 class="font-heading text-base font-medium text-highlighted">
      {{ t(`${KEY}.section.title`) }}
    </h3>
    <HuvelaRegion
      :query="completeness"
      :empty="{ icon: 'i-lucide-circle-check', title: t(`${KEY}.list.complete`), description: t(`${KEY}.section.description`) }"
    >
      <template #default>
        <p
          v-if="relationship && relationship.blocking > 0"
          class="text-sm text-error"
        >
          {{ t(`${KEY}.section.blocking`, { count: relationship.blocking }, relationship.blocking) }}
        </p>
        <CompletenessList :findings="relationship?.findings ?? []" />
        <div
          v-if="mayExempt && exemptable.length > 0"
          class="flex"
        >
          <UButton
            :label="t(`${KEY}.exemptions.exempt_open`)"
            icon="i-lucide-shield-off"
            color="neutral"
            variant="outline"
            @click="openExempt"
          />
        </div>
        <div
          v-if="relationship && relationship.exemptions.length > 0"
          class="flex flex-col gap-2"
        >
          <h4 class="text-sm font-medium text-highlighted">
            {{ t(`${KEY}.exemptions.title`) }}
          </h4>
          <ul
            role="list"
            class="grid grid-cols-1 gap-2"
          >
            <li
              v-for="exemption in relationship.exemptions"
              :key="exemption.id"
              class="flex flex-col gap-2 rounded-md border border-default p-3 @3xl:flex-row @3xl:items-center"
            >
              <div class="min-w-0 flex-1">
                <p class="font-medium text-highlighted">
                  {{ nameOf(exemption) }}
                </p>
                <p class="mt-1 text-sm text-muted">
                  {{ exemption.reason }}
                </p>
                <p class="mt-1 text-sm text-muted">
                  {{ t(`${KEY}.exemptions.follow_up_on`, { date: format.date(exemption.followUpBy) }) }}
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <UBadge
                  :label="t(`${KEY}.exemptions.badge`)"
                  color="info"
                  variant="subtle"
                />
                <UButton
                  v-if="mayExempt"
                  :label="t(`${KEY}.exemptions.lift_open`)"
                  color="neutral"
                  variant="outline"
                  @click="openLift(exemption)"
                />
              </div>
            </li>
          </ul>
        </div>
      </template>
    </HuvelaRegion>
    <ExemptionForm
      v-model:open="formOpen"
      :relationship-id="relationshipId"
      :purpose="PURPOSE"
      :mode="mode"
      :findings="exemptable"
      :exemption="chosen"
      :today="today"
      @saved="completeness.refresh()"
    />
  </section>
</template>
