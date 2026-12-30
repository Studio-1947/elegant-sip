/* ────────────────────────────────────────────────────────────────────────────
 * India's 28 states and 8 union territories.
 *
 * Checkout offers these as suggestions but accepts free text, so orders hold
 * spellings like "orissa" or "NCT of Delhi". STATE_ALIASES maps the common
 * variants (lowercased, trimmed) to the official name; anything else is
 * reported as not recognised rather than guessed.
 * ──────────────────────────────────────────────────────────────────────────── */

export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana',
  'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
  'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
] as const

export type IndianState = (typeof INDIAN_STATES)[number]

/** Lowercased variant → official name. Every official name maps to itself. */
export const STATE_ALIASES: Record<string, IndianState> = {
  ...Object.fromEntries(INDIAN_STATES.map((s) => [s.toLowerCase(), s])),
  ...Object.fromEntries(INDIAN_STATES.map((s) => [s.toLowerCase().replace(/ and /g, ' & '), s])),
  orissa: 'Odisha',
  'new delhi': 'Delhi',
  'nct of delhi': 'Delhi',
  'delhi nct': 'Delhi',
  pondicherry: 'Puducherry',
  uttaranchal: 'Uttarakhand',
  'j&k': 'Jammu and Kashmir',
  'j and k': 'Jammu and Kashmir',
  'daman and diu': 'Dadra and Nagar Haveli and Daman and Diu',
  'dadra and nagar haveli': 'Dadra and Nagar Haveli and Daman and Diu',
  'andaman & nicobar': 'Andaman and Nicobar Islands',
  'andaman and nicobar': 'Andaman and Nicobar Islands',
  'tamilnadu': 'Tamil Nadu',
  'westbengal': 'West Bengal',
  wb: 'West Bengal',
  up: 'Uttar Pradesh',
  mp: 'Madhya Pradesh',
  ap: 'Andhra Pradesh',
}

/** The official name for whatever was typed, or null when it is not an Indian state or territory. */
export function canonicalState(input: string | null | undefined): IndianState | null {
  if (!input) return null
  return STATE_ALIASES[input.trim().toLowerCase().replace(/\s+/g, ' ')] ?? null
}
