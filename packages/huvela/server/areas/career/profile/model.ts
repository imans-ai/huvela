import { z } from 'zod';
import { Id } from '../../../kernel/ids';

export const parts = ['aspiration', 'interests', 'mobility'] as const;
export const audiences = ['manager', 'hr'] as const;
export const targetInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('job'), ref: Id.schema }),
  z.object({ kind: z.literal('family'), ref: Id.schema }),
  z.object({ kind: z.literal('track'), ref: z.enum(['individual_contributor', 'management', 'executive']) }),
  z.object({ kind: z.literal('direction'), ref: z.enum(['leadership', 'specialist', 'lateral', 'broaden', 'stay']) }),
]);
export const interestInput = z.object({ target: targetInput, horizon: z.string().trim().max(160).optional(), note: z.string().trim().max(2000).optional() });
const mobilityInput = z.object({
  relocation: z.enum(['no', 'named_places', 'open']), places: z.array(z.string().trim().min(1).max(160)).max(25).optional(),
  travel: z.string().trim().max(160).optional(), arrangement: z.string().trim().max(160).optional(), shifts: z.string().trim().max(160).optional(),
  shortTerm: z.boolean().optional(), openToOpportunities: z.boolean().default(false), discoverable: z.boolean().default(false),
}).refine(value => value.relocation !== 'named_places' || !!value.places?.length);

export const saveProfileInput = z.object({ relationshipId: Id.schema, aspiration: z.string().trim().max(4000).nullable().optional(),
  interests: z.array(interestInput).max(50).optional(), interest: interestInput.optional(), mobility: mobilityInput.nullable().optional() });
export const shareProfileInput = z.object({ relationshipId: Id.schema, part: z.enum(parts), audience: z.enum(audiences), enabled: z.boolean() });
export const proposeInterestInput = interestInput.extend({ relationshipId: Id.schema, conversationId: Id.schema });
export const confirmInterestInput = z.object({ relationshipId: Id.schema, interestId: Id.schema, accept: z.boolean().default(true) });

export type ProfilePart = typeof parts[number];
export type CareerInterest = z.output<typeof interestInput> & {
  id: Id; recordedBy: string; source: 'self' | 'on_behalf'; state: 'proposed' | 'active' | 'withdrawn'; conversationId?: Id;
};
export interface ProfileContent {
  aspiration: string | null;
  interests: CareerInterest[];
  mobility: z.output<typeof mobilityInput> | null;
  sharing: { hr: Partial<Record<ProfilePart, boolean>>; manager: Partial<Record<ProfilePart, Id>> };
}
