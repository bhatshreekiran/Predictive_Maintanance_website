import { describe, expect, it } from 'vitest';
import {
  BIT_FLAG_DEFINITIONS,
  isValidTag,
  labelFor,
  severityFor,
  TAG_DEFINITIONS,
  TAG_MODE,
  tagMetaFor,
  toBitArray,
  toBits,
  toHex,
} from '../config/tagLabels';

describe('tagLabels configuration & helpers', () => {
  describe('toBits', () => {
    it('converts valid integers 0-15 to 4-bit binary strings', () => {
      expect(toBits(0)).toBe('0000');
      expect(toBits(1)).toBe('0001');
      expect(toBits(5)).toBe('0101');
      expect(toBits(10)).toBe('1010');
      expect(toBits(15)).toBe('1111');
    });

    it('returns "—" for out of range or nullish values', () => {
      expect(toBits(null)).toBe('—');
      expect(toBits(undefined)).toBe('—');
      expect(toBits(-1)).toBe('—');
      expect(toBits(16)).toBe('—');
      expect(toBits(NaN)).toBe('—');
    });
  });

  describe('toHex', () => {
    it('converts integers 0-15 to uppercase hex', () => {
      expect(toHex(0)).toBe('0x0');
      expect(toHex(9)).toBe('0x9');
      expect(toHex(10)).toBe('0xA');
      expect(toHex(15)).toBe('0xF');
    });

    it('returns "—" for invalid/nullish values', () => {
      expect(toHex(null)).toBe('—');
      expect(toHex(undefined)).toBe('—');
      expect(toHex(-1)).toBe('—');
      expect(toHex(16)).toBe('—');
    });
  });

  describe('isValidTag', () => {
    it('accepts only integers between 0 and 15 inclusive', () => {
      expect(isValidTag(0)).toBe(true);
      expect(isValidTag(15)).toBe(true);
      expect(isValidTag(7)).toBe(true);
      expect(isValidTag(-1)).toBe(false);
      expect(isValidTag(16)).toBe(false);
      expect(isValidTag(2.5)).toBe(false);
      expect(isValidTag(null)).toBe(false);
      expect(isValidTag(undefined)).toBe(false);
    });
  });

  describe('toBitArray', () => {
    it('returns 4-element array [b3, b2, b1, b0] (MSB to LSB)', () => {
      expect(toBitArray(0)).toEqual([0, 0, 0, 0]);
      expect(toBitArray(1)).toEqual([0, 0, 0, 1]);
      expect(toBitArray(5)).toEqual([0, 1, 0, 1]);
      expect(toBitArray(10)).toEqual([1, 0, 1, 0]);
      expect(toBitArray(15)).toEqual([1, 1, 1, 1]);
      expect(toBitArray(null)).toEqual([0, 0, 0, 0]);
    });
  });

  describe('labelFor, severityFor, and tagMetaFor', () => {
    it('defaults all 16 tags to placeholder "Tag <n>" and severity "unknown"', () => {
      for (let i = 0; i <= 15; i++) {
        expect(labelFor(i)).toBe(`Tag ${i}`);
        expect(severityFor(i)).toBe('unknown');
        const meta = tagMetaFor(i);
        expect(meta.label).toBe(`Tag ${i}`);
        expect(meta.severity).toBe('unknown');
        expect(meta.description).toBe('Meaning not yet defined');
      }
    });

    it('handles nullish or out-of-range values gracefully', () => {
      expect(labelFor(null)).toBe('No tag');
      expect(labelFor(undefined)).toBe('No tag');
      expect(labelFor(16)).toBe('Tag 16');
      expect(severityFor(null)).toBe('unknown');
      expect(tagMetaFor(null).label).toBe('No tag');
    });
  });

  describe('definitions and mode', () => {
    it('has 16 tag definitions with required structure', () => {
      expect(Object.keys(TAG_DEFINITIONS)).toHaveLength(16);
      for (let i = 0; i <= 15; i++) {
        expect(TAG_DEFINITIONS[i]).toBeDefined();
        expect(TAG_DEFINITIONS[i].tag).toBe(i);
        expect(TAG_DEFINITIONS[i].bits).toBe(toBits(i));
        expect(TAG_DEFINITIONS[i].severity).toBe('unknown');
      }
    });

    it('defaults TAG_MODE to single_state', () => {
      expect(TAG_MODE).toBe('single_state');
    });

    it('defines 4 bit flags with placeholders', () => {
      expect(BIT_FLAG_DEFINITIONS).toHaveLength(4);
      expect(BIT_FLAG_DEFINITIONS[0].bit).toBe(0);
      expect(BIT_FLAG_DEFINITIONS[3].bit).toBe(3);
    });
  });
});
