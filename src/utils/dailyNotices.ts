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
