<script setup lang="ts">
import { RequestMyEnrolmentForm, TransportDeclarationForm, myBenefitsSections, useContinuationAnswer, useMyBenefits } from '../../../areas/benefits';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.benefits.nav.my_benefits' }],
  permission: 'huvela.benefits.self',
});

const { t } = useI18n();
const benefits = useMyBenefits();
const continuation = useContinuationAnswer();
const session = useImansSession();
const sections = computed(() => myBenefitsSections().filter(section => section.permissions.every(permission => session.can(permission))));

async function answer(offerId: string, version: number, value: 'accepted' | 'declined') {
  if (await continuation.run({ offerId, answer: value }, { expectedVersion: version })) await benefits.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-benefits"
    width="medium"
  >
    <HuvelaRegion
      :query="benefits"
      :empty="{ icon: 'i-lucide-heart-handshake', title: t('huvela.benefits.mine.empty'), description: t('huvela.benefits.mine.empty_description') }"
    >
      <template #default="{ data }">
        <section
          v-for="relationship in data.relationships"
          :key="relationship.relationshipId"
          class="space-y-4"
        >
          <ul class="divide-y divide-default">
            <li
              v-for="plan in relationship.plans"
              :key="plan.id"
              class="flex min-h-16 flex-wrap items-center justify-between gap-2 py-3"
            >
              <span>{{ plan.name }}</span>
              <UBadge variant="soft">
                {{ t(`huvela.benefits.mine.${plan.pending ? 'pending' : plan.participation ?? (plan.eligible ? 'eligible' : 'ineligible')}`) }}
              </UBadge>
              <RequestMyEnrolmentForm
                v-if="plan.enrolmentOffer"
                :relationship-id="relationship.relationshipId"
                :plan-id="plan.id"
                :plan-name="plan.name"
                :offer="plan.enrolmentOffer"
                @saved="benefits.refresh()"
              />
            </li>
          </ul>
          <p v-if="relationship.transport">
            {{ t(`huvela.benefits.mine.${relationship.transportStale ? 'renew_transport' : relationship.transport}`) }}
          </p>
          <TransportDeclarationForm
            v-if="relationship.canDeclare"
            :relationship-id="relationship.relationshipId"
            :date="relationship.date"
            :address="relationship.transportAddress"
            @saved="benefits.refresh()"
          />
          <section
            v-for="offer in relationship.continuations"
            :key="offer.id"
            class="space-y-3"
          >
            <h2>{{ t('huvela.benefits.continuation.title') }}</h2>
            <p>{{ t('huvela.benefits.continuation.reply_by', { date: offer.optionUntil }) }}</p>
            <div class="flex flex-wrap gap-2">
              <UButton
                class="min-h-16"
                :label="t('huvela.benefits.continuation.accept')"
                :disabled="continuation.pending"
                @click="answer(offer.id, offer.version, 'accepted')"
              />
              <UButton
                class="min-h-16"
                variant="outline"
                :label="t('huvela.benefits.continuation.decline')"
                :disabled="continuation.pending"
                @click="answer(offer.id, offer.version, 'declined')"
              />
            </div>
            <ImansFormError :message="continuation.message" />
          </section>
        </section>
      </template>
    </HuvelaRegion>
    <component
      :is="section.component"
      v-for="section in sections"
      :key="section.id"
    />
  </ImansPage>
</template>
