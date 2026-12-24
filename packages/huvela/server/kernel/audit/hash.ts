/** SHA-256 in lowercase hex: the one hash the audit module uses, for content and for links. */
import { createHash } from 'node:crypto';

export const sha256Hex = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
