/**
 * ============================================================================
 * Analog Physical AI 4-Bit Tag Configuration & Helpers
 *
 * TODO: Replace with the confirmed table from the hardware/AI team.
 * The 4-bit tag (integer 0–15) is transmitted by the edge device with readings.
 * Its meanings ARE NOT KNOWN YET.
 * Display only: NEVER interpret, NEVER raise alerts from it, NEVER invent meanings.
 * NEVER use tag severity to change vibration zone, health score, or alert status.
 * ============================================================================
 */

export type TagSeverity = 'normal' | 'watch' | 'critical' | 'unknown';
export type TagMode = 'single_state' | 'bit_flags';

export interface TagDefinition {
  tag?: number;
  bits?: string;
  label: string;
  severity: TagSeverity;
  description: string;
}

export interface BitFlagDefinition {
  bit: number; // 0 to 3
  name: string;
  description: string;
}

/**
 * Operating mode for the 4-bit tag:
 * - 'single_state': Tag 0-15 is treated as an integer state identifier.
 * - 'bit_flags': Each of the 4 bits represents an independent boolean flag.
 */
export const TAG_MODE: TagMode = 'single_state';

/**
 * Checks whether an input is a valid 4-bit integer tag in range [0, 15].
 */
export function isValidTag(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 15;
}

/**
 * Converts integer 0-15 into a 4-character binary string, e.g. 10 -> "1010".
 * Returns "—" for null or invalid inputs.
 */
export function toBits(n: unknown): string {
  if (!isValidTag(n)) return '—';
  return n.toString(2).padStart(4, '0');
}

/**
 * Converts integer 0-15 into a hex string, e.g. 10 -> "0xA".
 * Returns "—" for null or invalid inputs.
 */
export function toHex(n: unknown): string {
  if (!isValidTag(n)) return '—';
  return `0x${n.toString(16).toUpperCase()}`;
}

/**
 * Placeholder map for 16 single-state tag values (0 to 15).
 * All prefilled as unknown with description "Meaning not yet defined".
 */
export const TAG_DEFINITIONS: Record<number, TagDefinition> = {
  0: { tag: 0, bits: '0000', label: 'Tag 0', severity: 'unknown', description: 'Meaning not yet defined' },
  1: { tag: 1, bits: '0001', label: 'Tag 1', severity: 'unknown', description: 'Meaning not yet defined' },
  2: { tag: 2, bits: '0010', label: 'Tag 2', severity: 'unknown', description: 'Meaning not yet defined' },
  3: { tag: 3, bits: '0011', label: 'Tag 3', severity: 'unknown', description: 'Meaning not yet defined' },
  4: { tag: 4, bits: '0100', label: 'Tag 4', severity: 'unknown', description: 'Meaning not yet defined' },
  5: { tag: 5, bits: '0101', label: 'Tag 5', severity: 'unknown', description: 'Meaning not yet defined' },
  6: { tag: 6, bits: '0110', label: 'Tag 6', severity: 'unknown', description: 'Meaning not yet defined' },
  7: { tag: 7, bits: '0111', label: 'Tag 7', severity: 'unknown', description: 'Meaning not yet defined' },
  8: { tag: 8, bits: '1000', label: 'Tag 8', severity: 'unknown', description: 'Meaning not yet defined' },
  9: { tag: 9, bits: '1001', label: 'Tag 9', severity: 'unknown', description: 'Meaning not yet defined' },
  10: { tag: 10, bits: '1010', label: 'Tag 10', severity: 'unknown', description: 'Meaning not yet defined' },
  11: { tag: 11, bits: '1011', label: 'Tag 11', severity: 'unknown', description: 'Meaning not yet defined' },
  12: { tag: 12, bits: '1100', label: 'Tag 12', severity: 'unknown', description: 'Meaning not yet defined' },
  13: { tag: 13, bits: '1101', label: 'Tag 13', severity: 'unknown', description: 'Meaning not yet defined' },
  14: { tag: 14, bits: '1110', label: 'Tag 14', severity: 'unknown', description: 'Meaning not yet defined' },
  15: { tag: 15, bits: '1111', label: 'Tag 15', severity: 'unknown', description: 'Meaning not yet defined' },
};

/**
 * Placeholder bit descriptions for bit_flags mode (Bit 0 to Bit 3).
 */
export const BIT_FLAG_DEFINITIONS: BitFlagDefinition[] = [
  { bit: 0, name: 'Bit 0', description: 'Flag 0 (meaning not yet defined)' },
  { bit: 1, name: 'Bit 1', description: 'Flag 1 (meaning not yet defined)' },
  { bit: 2, name: 'Bit 2', description: 'Flag 2 (meaning not yet defined)' },
  { bit: 3, name: 'Bit 3', description: 'Flag 3 (meaning not yet defined)' },
];

/**
 * Retrieves the display label for tag n.
 */
export function labelFor(n: unknown): string {
  if (n === null || n === undefined) return 'No tag';
  if (!isValidTag(n)) return typeof n === 'number' ? `Tag ${n}` : 'Unknown';
  return TAG_DEFINITIONS[n]?.label ?? `Tag ${n}`;
}

/**
 * Retrieves severity category for tag n.
 */
export function severityFor(n: unknown): TagSeverity {
  if (!isValidTag(n)) return 'unknown';
  return TAG_DEFINITIONS[n]?.severity ?? 'unknown';
}

/**
 * Retrieves complete metadata definition for tag n.
 */
export function tagMetaFor(n: unknown): TagDefinition {
  if (n === null || n === undefined) {
    return {
      label: 'No tag',
      severity: 'unknown',
      description: 'No tag data transmitted',
    };
  }
  if (!isValidTag(n)) {
    return {
      label: typeof n === 'number' ? `Tag ${n}` : 'Unknown',
      severity: 'unknown',
      description: 'Invalid or missing tag',
    };
  }
  return (
    TAG_DEFINITIONS[n] ?? {
      tag: n,
      bits: toBits(n),
      label: `Tag ${n}`,
      severity: 'unknown',
      description: 'Meaning not yet defined',
    }
  );
}

/**
 * Decomposes an integer 0-15 into an array of 4 binary bit values [bit3, bit2, bit1, bit0] (MSB to LSB).
 */
export function toBitArray(n: unknown): [number, number, number, number] {
  if (!isValidTag(n)) return [0, 0, 0, 0];
  return [
    (n & 8) ? 1 : 0,
    (n & 4) ? 1 : 0,
    (n & 2) ? 1 : 0,
    (n & 1) ? 1 : 0,
  ];
}
