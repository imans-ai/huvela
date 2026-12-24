/**
 * The port the `structure` kernel module declares (ADR 0005): how a Country Pack validates the pack
 * data of a Legal Entity or an Establishment. Brazilian tax allocation, FPAS, RAT and FAP live here
 * as pack data, never as columns (ADR 0004). A pack implements it in
 * `server/packs/<pack>/structure/` and registers it from this module's composition file.
 */
import { definePort } from '../country';
import type { PackData } from './schema';

/** The records that carry pack data. */
export type PackDataRecord = 'legal_entity' | 'establishment';

export interface PackDataIssue {
  /** Path inside the pack data (`['fpas']`). */
  readonly path: readonly string[];
  /** Copy key of what is wrong. */
  readonly i18nKey: string;
}

export interface PackDataAccepted {
  readonly valid: true;
  readonly value: PackData;
}

export interface PackDataRefused {
  readonly valid: false;
  readonly issues: readonly PackDataIssue[];
}

export type PackDataCheck = PackDataAccepted | PackDataRefused;

export interface EmployerAttributesPort {
  /** Validates and normalises the pack data of one record. */
  validate(record: PackDataRecord, data: PackData): PackDataCheck;
}

export const employerAttributesPort = definePort<EmployerAttributesPort>({
  name: 'structure.employerAttributes',
  statutory: false,
  labelKey: 'huvela.structure.ports.employer_attributes',
});
