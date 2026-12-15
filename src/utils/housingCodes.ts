/** Labels and formatting shared by the Housing Codes pages. */
import type { LegalDocStatus } from '../api/client';

export const DOC_STATUS_LABEL: Record<LegalDocStatus, string> = {
  UPLOADED: 'Uploaded', EXTRACTING: 'Reading…', REVIEW: 'Needs review', PUBLISHED: 'Published', FAILED: 'Failed', RETIRED: 'Retired',
};
export const DOC_STATUS_PILL: Record<LegalDocStatus, string> = {
  UPLOADED: 'info', EXTRACTING: 'info', REVIEW: 'pending', PUBLISHED: 'on', FAILED: 'danger', RETIRED: 'off',
};

export function day(epochSeconds: number | null | undefined): string {
  return epochSeconds ? new Date(epochSeconds * 1000).toLocaleDateString('en-US') : '—';
}

export function money(v: number | null | undefined): string {
  return `$${(v ?? 0).toFixed(v && v < 0.01 ? 4 : 2)}`;
}

export const LEVEL_LABEL = { FEDERAL: 'Federal', STATE: 'State', CITY: 'City' } as const;
