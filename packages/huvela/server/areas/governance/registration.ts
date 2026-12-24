/**
 * What the governance area registers at boot, called from its composition file: the subject kinds
 * of its records, the Catalog of optional consent purposes, how its Person ids move when two
 * Persons are merged (requests, consents and the reporters of Ethics Referrals follow the surviving
 * Person), and the handler of the consent expiry work.
 */
import { and, eq } from 'drizzle-orm';
import { registerCatalogKind } from '../../kernel/catalog';
import type { CommandContext } from '../../kernel/http';
import { type Id, subjectKinds } from '../../kernel/ids';
import { type MergeRepoint, registerMergeRepoint } from '../../kernel/people-port';
import { registerWorkHandler } from '../../kernel/scheduler';
import { consentExpiryWork, onConsentExpiry } from './consents';
import { ethicsChannelKind, ethicsReferralKind } from './ethics/kinds';
import { consentKind, consentPurpose, dataSubjectRequestKind, incidentRecordKind } from './kinds';
import { consent, dataSubjectRequest, governanceEthicsReporter } from './schema';

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  await ctx.tx.update(dataSubjectRequest).set({ personId: input.to })
    .where(and(eq(dataSubjectRequest.organizationId, ctx.organization.id), eq(dataSubjectRequest.personId, input.from)));
  await ctx.tx.update(consent).set({ personId: input.to })
    .where(and(eq(consent.organizationId, ctx.organization.id), eq(consent.personId, input.from)));
  await ctx.tx.update(governanceEthicsReporter).set({ personId: input.to })
    .where(and(eq(governanceEthicsReporter.organizationId, ctx.organization.id), eq(governanceEthicsReporter.personId, input.from)));
}

const mergeRepoint: MergeRepoint = { module: 'governance', moves: [dataSubjectRequest.personId, consent.personId, governanceEthicsReporter.personId], repoint };

export function registerGovernance(): void {
  subjectKinds.register(dataSubjectRequestKind, 'governance');
  subjectKinds.register(consentKind, 'governance');
  subjectKinds.register(incidentRecordKind, 'governance');
  subjectKinds.register(ethicsChannelKind, 'governance');
  subjectKinds.register(ethicsReferralKind, 'governance');
  registerCatalogKind(consentPurpose);
  registerMergeRepoint(mergeRepoint);
  registerWorkHandler(consentExpiryWork, onConsentExpiry);
}
