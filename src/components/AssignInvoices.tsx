import React, { useState } from 'react';
import { UserCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { computeInvoiceTotals, formatBDT } from '../data/seedData';
import { supabase } from '../lib/supabase';
import { Button, inputCls } from './ui';

/** Admin: choose which invoices a staff account works with. */
export const AssignInvoices: React.FC = () => {
  const { role, staff, invoices, showToast, refreshWorkspaceData } = useApp();
  const [open, setOpen] = useState(false);
  const [staffId, setStaffId] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [only, setOnly] = useState(true);
  const [busy, setBusy] = useState(true);
  if (role !== 'admin') return null;

  const team = staff.filter((s) => s.status === 'Active' && s.showroomCode && s.showroomCode !== 'ALL');
  const person = team.find((s) => s.id === staffId);
  const list = person ? invoices.filter((i) => i.showroomCode === person.showroomCode) : [];

  const choose = async (id: string) => {
    setStaffId(id);
    setBusy(true);
    if (!id) return;
    const { data, error } = await supabase.from('invoice_assignments').select('invoice_id').eq('staff_id', id);
    if (error) {
      showToast('Could not load this account. Nothing was changed.');
      setStaffId('');
      return;
    }
    setPicked(new Set((data || []).map((r: { invoice_id: string }) => r.invoice_id)));
    setOnly(staff.find((s) => s.id === id)?.invoiceScope === 'assigned' || !data?.length);
    setBusy(false);
  };

  const save = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('admin_set_invoice_assignments', {
      p_staff_id: staffId,
      p_invoice_ids: list.filter((i) => picked.has(i.id)).map((i) => i.id),
      p_assigned_only: only,
    });
    setBusy(false);
    if (error) return showToast(error.message);
    await refreshWorkspaceData({ silent: true });
    showToast('Invoice assignment saved.');
    setOpen(false);
  };

  if (!open) {
    return (
      <div>
        <Button icon={UserCheck} onClick={() => { setOpen(true); void choose(''); }}>Assign to staff</Button>
      </div>
    );
  }
  return (
    <div className="saas-card p-4 flex flex-col gap-3 text-[13px]">
      <strong>Assign invoices to a staff account</strong>
      <select aria-label="Staff account" className={inputCls} value={staffId} onChange={(e) => void choose(e.target.value)}>
        <option value="">Choose staff</option>
        {team.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.showroomCode}</option>)}
      </select>
      {person && (
        <>
          <p role="status" className={person.invoiceScope === 'assigned' ? 'text-success-strong' : 'text-error font-semibold'}>
            {person.invoiceScope === 'assigned'
              ? 'This account is limited to its saved invoices and ones it creates.'
              : 'This account still sees every invoice in its showroom. Press Save to limit it.'}
          </p>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />
            This account works only with ticked invoices and ones it creates
          </label>
          <div className="max-h-72 overflow-y-auto divide-y divide-outline-variant border border-outline-variant rounded-lg">
            {list.map((i) => (
              <label key={i.id} className="flex items-center gap-2 px-3 py-2">
                <input
                  type="checkbox"
                  checked={picked.has(i.id)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.target.checked) next.add(i.id);
                    else next.delete(i.id);
                    setPicked(next);
                  }}
                />
                <span className="flex-1 min-w-0 truncate">{i.invoiceNo} · {i.customerName}</span>
                <span className="tabular-nums">{formatBDT(computeInvoiceTotals(i).grandTotal, 0)}</span>
              </label>
            ))}
            {!list.length && <p className="px-3 py-2">No invoices in this showroom yet.</p>}
          </div>
        </>
      )}
      <div className="flex gap-2">
        <Button variant="primary" disabled={!person || busy} onClick={() => void save()}>
          {only ? `Save ${list.filter((i) => picked.has(i.id)).length} selected` : 'Save (show all)'}
        </Button>
        <Button onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </div>
  );
};
