import React from 'react';
import { useApp } from '../context/AppContext';
import type { Invoice } from '../types';
import { inputCls } from './ui';

/** Starts as the signed-in person; a colleague from the same showroom can be chosen instead. */
export const RepresentativeField: React.FC<{ invoice: Invoice; onChange: (id: string, name: string) => void }> = ({ invoice, onChange }) => {
  const { staff, activeStaff } = useApp();
  const team = staff.filter((s) => s.showroomCode === invoice.showroomCode && s.status === 'Active');
  const current = invoice.salespersonId || (invoice.staffName === activeStaff.name ? activeStaff.id : '');
  if (invoice.status === 'Finalized') return <p className="text-[13px] font-semibold text-on-surface">{invoice.staffName}</p>;
  return (
    <select
      aria-label="Representative"
      className={`${inputCls} !h-9 mt-1`}
      value={current}
      onChange={(e) => {
        const person = team.find((s) => s.id === e.target.value) || (e.target.value === activeStaff.id ? activeStaff : undefined);
        if (person) onChange(person.id, person.name);
      }}
    >
      {!current && <option value="">{invoice.staffName || 'Choose a person'}</option>}
      {!team.some((s) => s.id === activeStaff.id) && <option value={activeStaff.id}>{activeStaff.name}</option>}
      {team.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
  );
};
