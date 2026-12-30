import React, { useState } from 'react';
import { Clock } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { setDeliveryTimeDb } from '../services/supabaseData';
import type { Invoice } from '../types';
import { formatDeliveryTime } from '../utils/dailyNotices';
import { Button, inputCls } from './ui';

/** Delivery opens only after the factory completes production; then staff pick an AM/PM time. */
export const DeliveryTime: React.FC<{ invoice: Invoice }> = ({ invoice }) => {
  const { showToast, refreshWorkspaceData, isDemoMode } = useApp();
  const saved = /^(\d\d):(\d\d)$/.exec(invoice.deliveryTime || '');
  const savedHour = saved ? Number(saved[1]) : 12;
  const [hour, setHour] = useState(String(savedHour % 12 || 12));
  const [minute, setMinute] = useState(saved?.[2] ?? '00');
  const [half, setHalf] = useState(savedHour >= 12 ? 'PM' : 'AM');
  const [busy, setBusy] = useState(false);

  if ((invoice.productionStatus || 'Not Started') !== 'Completed') {
    return (
      <div className="cf-notice cf-wait rounded-xl border-2 p-4 text-[13px] text-on-surface" role="status">
        <strong>Waiting for the factory.</strong> Delivery options open after the Factory Manager marks production
        Completed. Current: {invoice.productionStatus || 'Not Started'}.
      </div>
    );
  }
  if (isDemoMode) return null;

  const save = async () => {
    const h = (Number(hour) % 12) + (half === 'PM' ? 12 : 0);
    setBusy(true);
    try {
      await setDeliveryTimeDb(invoice.id, `${String(h).padStart(2, '0')}:${minute}`);
      await refreshWorkspaceData({ silent: true });
      showToast('Delivery time saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save the delivery time.');
    } finally {
      setBusy(false);
    }
  };
  const select = `${inputCls} !w-[76px]`;
  return (
    <div className="cf-notice cf-ready rounded-xl border-2 p-4 flex flex-wrap items-center gap-2 text-[13px]">
      <Clock className="w-4 h-4 text-primary" />
      <strong className="mr-1">Delivery time{invoice.deliveryTime ? `: ${formatDeliveryTime(invoice.deliveryTime)}` : ''}</strong>
      <select aria-label="Hour" className={select} value={hour} onChange={(e) => setHour(e.target.value)}>
        {Array.from({ length: 12 }, (_, i) => String(i + 1)).map((v) => <option key={v}>{v}</option>)}
      </select>
      <select aria-label="Minute" className={select} value={minute} onChange={(e) => setMinute(e.target.value)}>
        {Array.from(new Set([minute, '00', '15', '30', '45'])).sort().map((v) => <option key={v}>{v}</option>)}
      </select>
      <select aria-label="AM or PM" className={select} value={half} onChange={(e) => setHalf(e.target.value)}>
        <option>AM</option>
        <option>PM</option>
      </select>
      <Button size="sm" variant="primary" disabled={busy} onClick={() => void save()}>Save time</Button>
    </div>
  );
};
