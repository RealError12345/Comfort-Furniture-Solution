import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { computeInvoiceTotals, formatBDT } from '../data/seedData';
import { supabase } from '../lib/supabase';
import { isSale } from '../utils/analytics/engine';
import { todayIsoDhaka } from '../utils/attendance';
import { Button, inputCls } from './ui';

type Closing = { id: string; year: number; closed_at: string; reopened_at: string | null; summary: { billed: number; collected: number; outstanding: number; invoices: number } };

/** Admin only. Archives a year; nothing is deleted. Several deliberate steps prevent accidents. */
export const YearClosing: React.FC = () => {
  const { role, invoices, showToast } = useApp();
  const today = todayIsoDhaka();
  const year = today.slice(5) === '12-31' ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const [history, setHistory] = useState<Closing[]>([]);
  const [backedUp, setBackedUp] = useState(false);
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const { data } = await supabase.from('year_closings').select('*').order('closed_at', { ascending: false });
    setHistory((data as Closing[]) || []);
  };
  useEffect(() => {
    if (role === 'admin') void load();
  }, [role]);
  if (role !== 'admin') return null;

  const inYear = invoices.filter((i) => i.invoiceDate.startsWith(String(year)));
  const sales = inYear.filter(isSale).map((i) => ({ i, t: computeInvoiceTotals(i) }));
  const sum = (k: 'grandTotal' | 'paidAmount' | 'dueAmount') => sales.reduce((n, x) => n + x.t[k], 0);
  const overpaid = sales.filter((x) => x.t.overpaidAmount > 0).length;
  const noProduction = sales.filter((x) => x.i.deliveryStatus === 'Delivered' && x.i.productionStatus !== 'Completed').length;
  const drafts = inYear.filter((i) => i.status === 'Draft').length;
  const closed = history.some((h) => h.year === year && !h.reopened_at);

  const download = () => {
    const cell = (v: string | number) => {
      const s = String(v);
      return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
    };
    const rows = [['Invoice', 'Date', 'Showroom', 'Status', 'Customer', 'Phone', 'Total', 'Paid', 'Due', 'Delivery']].concat(
      inYear.map((i) => {
        const t = computeInvoiceTotals(i);
        return [i.invoiceNo, i.invoiceDate, i.showroomCode, i.voided ? 'Voided' : i.status, i.customerName, i.customerPhone, t.grandTotal, t.paidAmount, t.dueAmount, i.deliveryStatus].map(String);
      })
    );
    const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `year-${year}-backup.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setBackedUp(true);
  };

  const close = async () => {
    if (!window.confirm(`Close ${year}? Dashboard totals will start again from zero.`)) return;
    setBusy(true);
    const { data: auth } = await supabase.auth.getUser();
    const check = await supabase.auth.signInWithPassword({ email: auth.user?.email || '', password });
    const result = check.error ? { error: { message: 'The password is not correct.' } } : await supabase.rpc('admin_close_year', { p_year: year, p_confirm: typed });
    setBusy(false);
    setPassword('');
    if (result.error) return showToast(result.error.message);
    showToast(`${year} is closed. Reload the page to see the new totals.`);
    setTyped('');
    void load();
  };

  return (
    <div className="saas-card p-5 flex flex-col gap-3 text-[13px]">
      <strong className="text-[15px]">Year closing and audit: {year}</strong>
      <p>
        {sales.length} sales · billed {formatBDT(sum('grandTotal'), 0)} · collected {formatBDT(sum('paidAmount'), 0)} · unpaid {formatBDT(sum('dueAmount'), 0)}
      </p>
      <p className={overpaid || noProduction || drafts ? 'text-error' : 'text-success'}>
        To review: {overpaid} overpaid, {noProduction} delivered without completed production, {drafts} drafts.
      </p>
      <p>Nothing is deleted. Customers, buying history, unpaid dues, deliveries and warranties stay. Invoice numbers continue.</p>
      {!closed && (
        <>
          <Button onClick={download}>1. Download backup</Button>
          <label>2. Type CLOSE {year}
            <input className={inputCls} value={typed} disabled={!backedUp} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </label>
          <label>3. Admin password
            <input type="password" className={inputCls} value={password} disabled={!backedUp} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          </label>
          <Button variant="danger" disabled={!backedUp || busy || typed !== `CLOSE ${year}` || !password} onClick={() => void close()}>Close {year}</Button>
        </>
      )}
      {history.map((h) => (
        <div key={h.id} className="border-t border-outline-variant pt-2 flex flex-wrap items-center gap-2">
          <span className="flex-1">
            {h.year}: {h.reopened_at ? 'reopened' : 'closed'} · billed {formatBDT(h.summary.billed, 0)} · unpaid then {formatBDT(h.summary.outstanding, 0)}
          </span>
          {!h.reopened_at && Date.now() - Date.parse(h.closed_at) < 7 * 864e5 && (
            <Button
              size="sm"
              onClick={async () => {
                if (!window.confirm(`Undo the ${h.year} closing?`)) return;
                const { error } = await supabase.rpc('admin_reopen_year', { p_id: h.id });
                showToast(error ? error.message : 'Closing undone. Reload the page.');
                void load();
              }}
            >
              Undo
            </Button>
          )}
        </div>
      ))}
    </div>
  );
};
