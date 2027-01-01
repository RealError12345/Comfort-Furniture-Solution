/** Splits a specification line such as "Order Type: Customised" or "Fabric — Body: Red" into label and value. */
export interface SpecLine {
  label: string;
  value: string;
  /** Main points are shown on a tinted band. */
  key: boolean;
}

const KEY_LABELS = ['Order Type', 'Description', 'Product Notes', 'Additional Specs', 'Extra Note'];
const LABELS = [
  ...KEY_LABELS, 'Bed Size', 'Length', 'Bedhead', 'Slat (হাইসা)', 'Fabric', 'Bed Storage', 'Sofa Type', 'Seating',
  'Sofa Details', 'Divan', 'Seaters', 'Frame', 'Leg', 'Foam', 'Cushion', 'Model', 'Warranty', 'Referred By',
];

export function parseSpecLine(line: string): SpecLine | null {
  const label = LABELS.find((l) => line.startsWith(`${l}: `) || line.startsWith(`${l} — `));
  if (!label) return null;
  const value = line.slice(label.length).replace(/^(: | — )/, '');
  // Dimension lines start with "Length:"; show them under one clear heading.
  if (label === 'Length') return { label: 'Dimensions', value: line, key: false };
  return { label, value, key: KEY_LABELS.includes(label) };
}
