import { computeInvoiceTotals, formatBDT } from '../data/seedData';
import type {
  DailyBranchNoticeGroup,
  DailyOperationsNotice,
  Invoice,
  MeasurementRequest,
  Showroom,
  UserRole,
  WarrantyRecord,
} from '../types';

export function formatNoticeDateHeading(isoDate: string): string {
  const safe = /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? `${isoDate}T00:00:00` : isoDate;
  const d = new Date(safe);
  if (Number.isNaN(d.getTime())) return isoDate;
  const dayMonthYear = d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const weekday = d.toLocaleDateString('en-US', { weekday: 'long' });
  return `${dayMonthYear} (${weekday})`;
}

export function formatNoticePaymentSummary(params: {
  paymentNote?: string;
  paymentStatus?: string;
  dueAmount: number;
}): string {
  const note = (params.paymentNote || '').trim();
  if (note) return note;
  if (params.dueAmount <= 0 || params.paymentStatus === 'Paid') {
    return 'Fully paid.';
  }
  return `Remaining balance ${formatBDT(params.dueAmount, 0)} due.`;
}

/**
 * Pure client/demo fallback builder for Daily Operations Notices from local/sandbox
 * workspace records (production mode uses the backend RPC rpc_get_daily_operations_notices).
 */
export function buildDailyNoticesFromState(params: {
  dateIso: string;
  todayIso: string;
  role: UserRole;
  activeShowroomCode: string;
  showrooms: Showroom[];
  invoices: Invoice[];
  warranties: WarrantyRecord[];
  measurementRequests: MeasurementRequest[];
}): DailyOperationsNotice {
  const isAll = params.role === 'admin';
  const targetShowrooms = params.showrooms
    .filter((sr) => sr.status === 'Active' && (isAll || sr.code === params.activeShowroomCode))
    .sort((a, b) => a.code.localeCompare(b.code));

  const branches: DailyBranchNoticeGroup[] = targetShowrooms.map((sr) => {
    const deliveries = params.invoices
      .filter(
        (inv) =>
          inv.showroomCode === sr.code &&
          inv.status === 'Finalized' &&
          !inv.voided &&
          (inv.expectedDeliveryDate === params.dateIso ||
            (inv.deliveryStatus === 'Overdue' && params.dateIso === params.todayIso))
      )
      .sort((a, b) => (a.deliveryTime || '99:99').localeCompare(b.deliveryTime || '99:99'))
      .map((inv) => {
        const totals = computeInvoiceTotals(inv);
        return {
          invoiceId: inv.id,
          invoiceNo: inv.invoiceNo,
          deliveryTime: inv.deliveryTime?.trim() || 'Flexible',
          deliveryStatus: inv.deliveryStatus,
          productionStatus: inv.productionStatus || 'Not Started',
          expectedDeliveryDate: inv.expectedDeliveryDate,
          salespersonName: inv.staffName,
          customerName: inv.customerName,
          customerPhone: inv.customerPhone,
          customerAddress: inv.customerAddress,
          paymentNote: inv.paymentNotes || '',
          paymentStatus: totals.paymentStatus,
          dueAmount: totals.dueAmount,
          deliveryNotes: inv.deliveryNotes || '',
          deliveryInstructions: inv.additionalDetails?.deliveryInstructions || '',
          customerRequests: inv.additionalDetails?.customerRequests || '',
        };
      });

    return {
      showroomId: sr.id,
      showroomCode: sr.code,
      showroomName: sr.name,
      deliveries,
    };
  });

  const measurementRequests = params.measurementRequests.filter(
    (m) =>
      (m.status === 'Pending' || m.status === 'Scheduled') &&
      (isAll || m.showroomCode === params.activeShowroomCode)
  );

  const customerComplaints = params.warranties
    .filter(
      (w) =>
        w.hasComplaint &&
        (w.status === 'New Complaint' || w.status === 'Accepted / In Progress') &&
        (isAll || w.showroom === params.activeShowroomCode)
    )
    .map((w) => ({
      complaintId: w.dbComplaintId || w.id,
      complaintCode: w.id,
      showroomCode: w.showroom,
      showroomName: params.showrooms.find((s) => s.code === w.showroom)?.name || w.showroom,
      invoiceId: params.invoices.find((inv) => inv.invoiceNo === w.invoiceNo)?.id || '',
      invoiceNo: w.invoiceNo,
      customerName: w.customerName,
      customerPhone: w.phone,
      productName: w.productName,
      status: w.status,
      complaintDate: w.complaintDate,
      problemDesc: w.problemDesc,
    }));

  return {
    date: params.dateIso,
    branches,
    measurementRequests,
    customerComplaints,
  };
}

/** "14:30" becomes "2:30 PM"; other text is returned unchanged. */
export function formatDeliveryTime(value?: string): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(value || '');
  if (!m) return value || '';
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
}

/** The WhatsApp message staff copy and share. "Nai" means there is nothing. */
export function buildNoticeText(notice: DailyOperationsNotice): string {
  const [y, mo, d] = notice.date.split('-');
  const weekday = new Date(`${notice.date}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long' });
  const lines = [`${d}.${mo}.${y.slice(2)}`, `${weekday} delivery:`, ''];
  const busy = notice.branches.filter((b) => b.deliveries.length);
  if (!busy.length) lines.push('Nai❌❌', '');
  for (const branch of busy) {
    lines.push(`${branch.showroomName} :`);
    branch.deliveries.forEach((x, i) => {
      const pay = x.paymentNote.trim() || (x.dueAmount > 0 ? `due BDT ${Math.round(x.dueAmount).toLocaleString('en-US')}` : 'due full paid');
      const when = x.deliveryStatus === 'Delivered' ? 'delivery hoye geche ✅'
        : x.deliveryTime && x.deliveryTime !== 'Flexible' ? `${formatDeliveryTime(x.deliveryTime)} e delivery hobe`
        : 'delivery time fix hoyni';
      const notes = [x.deliveryInstructions, x.deliveryNotes, x.customerRequests].map((n) => n.trim()).filter(Boolean).join(', ');
      const flags = [
        x.deliveryStatus === 'Overdue' ? 'OVERDUE‼️' : '',
        x.productionStatus !== 'Completed' && x.deliveryStatus !== 'Delivered' ? 'factory te ready hoyni⏳' : '',
      ].filter(Boolean).join(' ');
      lines.push(` ${i + 1}.${x.invoiceNo}(${pay})(address: ${x.customerAddress || 'nai'})- ${when}${notes ? `, ${notes}` : ''}${flags ? ` ${flags}` : ''} -mob: ${x.customerPhone} | ${x.salespersonName || '-'}`);
    });
    lines.push('');
  }
  lines.push('Measurement request :');
  if (!notice.measurementRequests.length) lines.push('Nai❌❌');
  notice.measurementRequests.forEach((m, i) => lines.push(` ${i + 1}.${m.showroomName}: ${m.customerName} (address: ${m.address}) - ${m.preferredDate}${m.preferredTime ? ` ${formatDeliveryTime(m.preferredTime)}` : ''}${m.productSummary ? `, ${m.productSummary}` : ''} -mob: ${m.customerPhone} | ${m.createdByName || '-'}`));
  lines.push('', 'Customer complain :');
  if (!notice.customerComplaints.length) lines.push(' Nai❌❌');
  notice.customerComplaints.forEach((c, i) => lines.push(` ${i + 1}.${c.showroomName}: ${c.invoiceNo} ${c.productName} - ${c.problemDesc} -mob: ${c.customerPhone} (${c.customerName})`));
  return lines.join('\n');
}
