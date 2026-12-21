import { Customer } from '../types';

/**
 * Strips spaces, hyphens, parentheses, and decorative punctuation for comparison,
 * keeping only numeric digits.
 */
export function stripToDigits(value: string): string {
  return (value || '').replace(/\D/g, '');
}

/**
 * Validates and normalizes a Bangladeshi mobile number into canonical 11-digit
 * local format (01[3-9]XXXXXXXX) for searching and duplicate detection.
 *
 * Accepted equivalent formats (including with spaces, hyphens, parentheses):
 * - 01761111111
 * - +8801761111111
 * - 8801761111111
 * - 1761111111
 *
 * Returns null if the input does not match a valid Bangladeshi mobile number.
 */
export function normalizeBangladeshiPhone(input: string): string | null {
  const trimmed = (input || '').trim();
  if (!trimmed) return null;

  // Reject characters other than digits, spaces, hyphens, parentheses, dots, or leading +
  if (!/^[+\d\s().-]+$/.test(trimmed)) {
    return null;
  }

  const digits = stripToDigits(trimmed);

  // 11-digit local: 01[3-9] + 8 digits
  if (/^01[3-9]\d{8}$/.test(digits)) {
    return digits;
  }

  // 13-digit with country code 880: 8801[3-9] + 8 digits
  if (/^8801[3-9]\d{8}$/.test(digits)) {
    return '0' + digits.slice(3);
  }

  // 14-digit accidental extra zero after 880: 88001[3-9] + 8 digits
  if (/^88001[3-9]\d{8}$/.test(digits)) {
    return digits.slice(3);
  }

  // 10-digit without leading zero: 1[3-9] + 8 digits
  if (/^1[3-9]\d{8}$/.test(digits)) {
    return '0' + digits;
  }

  return null;
}

export interface PhoneValidationResult {
  valid: boolean;
  normalized: string | null;
  error?: string;
}

/**
 * Validates Bangladeshi mobile numbers while accepting spaces, hyphens, +880, 880, 01..., or 1...
 * Preserves the original user-entered string separately.
 */
export function validateBangladeshiPhone(input: string): PhoneValidationResult {
  const trimmed = (input || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      normalized: null,
      error: 'Mobile number is required (e.g., 01761111111).',
    };
  }

  if (!/^[+\d\s().-]+$/.test(trimmed)) {
    return {
      valid: false,
      normalized: null,
      error: 'Enter digits only (optional +880 prefix, spaces, or hyphens allowed).',
    };
  }

  const normalized = normalizeBangladeshiPhone(trimmed);
  if (!normalized) {
    const digits = stripToDigits(trimmed);
    if (digits.length < 10) {
      return {
        valid: false,
        normalized: null,
        error: 'Bangladeshi mobile number is too short (expected 11 digits starting with 01).',
      };
    }
    if (digits.length > 14) {
      return {
        valid: false,
        normalized: null,
        error: 'Mobile number has too many digits for a Bangladeshi number.',
      };
    }
    return {
      valid: false,
      normalized: null,
      error: 'Enter a valid Bangladeshi mobile number (e.g., 01761111111 or +8801761111111).',
    };
  }

  return { valid: true, normalized };
}

/**
 * Generates candidate search strings for real-time partial and full phone matching.
 * Avoids false positives on short unrelated fragments while matching any BD format.
 */
function buildSearchCandidates(query: string): {
  fullNormalized: string | null;
  partialCandidates: string[];
} {
  const fullNormalized = normalizeBangladeshiPhone(query);
  if (fullNormalized) {
    return {
      fullNormalized,
      partialCandidates: [fullNormalized, fullNormalized.slice(1)],
    };
  }

  const digits = stripToDigits(query);
  if (!digits) {
    return { fullNormalized: null, partialCandidates: [] };
  }

  const candidates = new Set<string>([digits]);

  if (digits.startsWith('880')) {
    const localPart = digits.slice(3);
    if (localPart) {
      candidates.add(localPart);
      if (localPart.startsWith('1')) {
        candidates.add('0' + localPart);
      }
    }
  } else if (digits.startsWith('88')) {
    const localPart = digits.slice(2);
    if (localPart.startsWith('01')) {
      candidates.add(localPart);
    }
  } else if (/^1[3-9]/.test(digits)) {
    candidates.add('0' + digits);
  }

  return {
    fullNormalized: null,
    partialCandidates: Array.from(candidates).filter((c) => c.length >= 2),
  };
}

/**
 * Matches a stored customer/invoice/warranty phone number against a user search query
 * in real time across 017..., +88017..., 88017..., 17..., and spaced/hyphenated inputs.
 */
export function matchesPhoneQuery(storedPhone: string, query: string): boolean {
  const q = (query || '').trim();
  if (!q) return true;

  const storedDigits = stripToDigits(storedPhone);
  const storedNormalized = normalizeBangladeshiPhone(storedPhone);
  const { fullNormalized, partialCandidates } = buildSearchCandidates(q);

  // If the query is a complete valid BD mobile number, enforce strict normalized equality
  // so 01761111111 never falsely matches 01761111112.
  if (fullNormalized) {
    if (storedNormalized) {
      return storedNormalized === fullNormalized;
    }
    return storedDigits === fullNormalized || storedDigits.endsWith(fullNormalized.slice(1));
  }

  // Real-time partial matching while staff type
  if (partialCandidates.length === 0) {
    return storedPhone.toLowerCase().includes(q.toLowerCase());
  }

  return partialCandidates.some((cand) => {
    if (storedNormalized && storedNormalized.includes(cand)) return true;
    return storedDigits.includes(cand);
  });
}

/**
 * Matches a search string against customer name, phone (all BD formats), or optional extra fields.
 */
export function matchesCustomerSearch(
  query: string,
  fields: { name?: string; phone?: string; extra?: string | Array<string | undefined> }
): boolean {
  const q = (query || '').trim();
  if (!q) return true;
  const qLower = q.toLowerCase();

  if (fields.name && fields.name.toLowerCase().includes(qLower)) return true;
  const extraList = Array.isArray(fields.extra)
    ? fields.extra
    : fields.extra
      ? [fields.extra]
      : [];
  if (extraList.some((f) => f && f.toLowerCase().includes(qLower))) return true;
  if (fields.phone && matchesPhoneQuery(fields.phone, q)) return true;

  return false;
}

/**
 * Finds all existing customer records that share the same normalized BD mobile number.
 */
export function findDuplicateCustomersByPhone(
  customers: Customer[],
  phoneInput: string,
  excludeCustomerId?: string
): Customer[] {
  const normalized = normalizeBangladeshiPhone(phoneInput);
  if (!normalized) return [];

  return customers.filter((c) => {
    if (excludeCustomerId && c.id === excludeCustomerId) return false;
    const custNorm = c.normalizedPhone || normalizeBangladeshiPhone(c.phone);
    return custNorm === normalized;
  });
}
