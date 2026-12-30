import { useApp } from '../context/AppContext';

/** True for a staff account that works with its assigned invoices, so screens say "My". */
export function useMyInvoicesOnly(): boolean {
  const { role, staff, activeStaff } = useApp();
  return role === 'staff' && staff.find((s) => s.id === activeStaff.id)?.invoiceScope === 'assigned';
}
