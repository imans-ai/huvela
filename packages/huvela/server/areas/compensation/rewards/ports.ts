/**
 * Ports declared by operation group `rewards` of the `compensation` area (Country Pack ports, ports
 * other areas implement, registries). Re-exported by the area's `ports.ts`, the file Country Packs
 * and other areas' composition files import.
 */
import { definePort } from '../../../kernel/country';
import type { OperationContext, CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Money, MoneyJson } from '../../../kernel/quantities';
import type { LocalDate } from '../../../kernel/time';
import type { ChoiceLine, ProgramTerms } from './domain/choice';

export interface ChoiceOffer {
  readonly planId: Id;
  readonly option: string;
  readonly name: string;
  readonly category: string;
  readonly eligible: boolean;
  readonly reason?: string;
  readonly quoteToken: string;
}

type ChoiceSubject = { relationshipId: Id; on: LocalDate };
export type BenefitCatalogue = (ctx: OperationContext, input: ChoiceSubject) => Promise<readonly ChoiceOffer[]>;
export type BenefitEnrolment = (ctx: CommandContext, input: ChoiceSubject & { offers: readonly ChoiceOffer[]; key: string; defaulted: boolean }) => Promise<{
  state: 'enrolled' | 'action_required'; references: string[];
}>;

let catalogue: BenefitCatalogue | undefined;
let enrolment: BenefitEnrolment | undefined;

export function registerBenefitChoiceAdapters(read: BenefitCatalogue, submit: BenefitEnrolment): () => void {
  const prior = [catalogue, enrolment] as const;
  catalogue = read;
  enrolment = submit;
  return () => {
    if (catalogue === read && enrolment === submit) [catalogue, enrolment] = prior;
  };
}

export const benefitCatalogue = () => catalogue;
export const benefitEnrolment = () => enrolment;

export interface BenefitChoiceRules {
  readonly newHireDays: number;
  readonly lifeEventDays: number;
  reviewProgram(terms: ProgramTerms): readonly string[];
  reviewElection(terms: ProgramTerms, lines: readonly ChoiceLine[]): readonly string[];
}

export const benefitChoicePort = definePort<BenefitChoiceRules>({
  name: 'compensation.benefitChoice',
  statutory: false,
  labelKey: 'huvela.compensation.rewards.choices',
});

export interface RewardPayAmount extends MoneyJson {
  readonly unit: string;
}

export interface RewardFixedAmount extends RewardPayAmount {
  readonly name?: string;
  readonly names?: Readonly<Record<string, string>>;
  readonly labelKey?: string;
}

export interface RewardPayFacts {
  readonly base: RewardPayAmount | null;
  readonly fixed: readonly RewardFixedAmount[];
  readonly fixedKnown: boolean;
}

export type RewardPay = (ctx: OperationContext, input: { relationshipIds: readonly Id[]; on: LocalDate }) => Promise<ReadonlyMap<Id, RewardPayFacts>>;

export interface BenefitCostLine extends MoneyJson {
  readonly name: string;
  readonly source: 'contract' | 'estimated';
  readonly benefitSource?: 'law' | 'collective_clause' | 'policy' | 'contract';
}

/** The annual employer-paid cost at current terms. A known empty list is not `unsupported`. */
export type BenefitCostAnswer = { readonly status: 'known' | 'partial'; readonly lines: readonly BenefitCostLine[] } | { readonly status: 'unsupported' };
export type BenefitCost = (ctx: OperationContext, input: { relationshipId: Id; on: LocalDate }) => Promise<BenefitCostAnswer>;

let readPay: RewardPay | undefined;
let readCost: BenefitCost | undefined;

export function registerRewardPay(read: RewardPay): () => void {
  const previous = readPay;
  readPay = read;
  return () => {
    if (readPay === read) readPay = previous;
  };
}

/** Register the adapter to `benefits.costOf` from composition when Benefits serves it. */
export function registerBenefitCost(read: BenefitCost): () => void {
  const previous = readCost;
  readCost = read;
  return () => {
    if (readCost === read) readCost = previous;
  };
}

export const rewardPay = () => readPay;
export const benefitCost = () => readCost;

export interface AnnualisedPay {
  readonly regular: Money;
  readonly thirteenth?: Money;
  readonly vacationPremium?: Money;
}

export interface RewardPayBasis {
  annualise(amount: Money, input: { unit: string; relationshipKind: string; base: boolean }): AnnualisedPay | null;
}

export const rewardPayBasisPort = definePort<RewardPayBasis>({
  name: 'compensation.annualisePay',
  statutory: false,
  labelKey: 'huvela.compensation.rewards.annualise',
});
