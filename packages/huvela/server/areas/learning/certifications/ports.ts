export const STATUTORY_CERTIFICATIONS_DATASET = 'learning.statutory-certifications';

export type StatutoryCertifications = {
  review: 'incomplete' | 'reviewed';
  certifications: Record<string, {
    basis: string;
    minimumMinutes: number | null;
    validityMonths: number | null;
    deliveryConstraint: 'any' | 'in_person_only' | null;
    absenceDays: number | null;
    movementTypes: string[];
  }>;
};
