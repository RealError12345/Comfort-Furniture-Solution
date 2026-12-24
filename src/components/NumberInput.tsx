import React, { useState } from 'react';

/** Number box that empties a 0 when clicked, so typing does not start after a stuck zero. */
export const NumberInput: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({ value, onFocus, onChange, onBlur, ...props }) => {
  const [draft, setDraft] = useState<string | null>(null);
  // While editing, show what was typed, unless the form adjusted it (for example to a maximum).
  const shown = draft !== null && (draft === '' || Number(draft) === Number(value)) ? draft : (value ?? '');
  return (
    <input
      {...props}
      type="number"
      className={`${props.className ?? ''} focus:placeholder:text-transparent`}
      value={shown}
      onFocus={(e) => {
        setDraft(Number(value) === 0 ? '' : String(value ?? ''));
        onFocus?.(e);
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        onChange?.(e);
      }}
      onBlur={(e) => {
        setDraft(null);
        onBlur?.(e);
      }}
    />
  );
};
