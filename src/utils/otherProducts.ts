import {
  Invoice,
  OrderForm,
  OtherProductCategory,
  OtherProductItem,
  ProductTemplate,
  StaffMember,
  UserRole,
} from '../types';
import { formatWarrantyPeriodText } from './warranty';

export const OTHER_PRODUCT_CATEGORIES: OtherProductCategory[] = [
  'Dining Table',
  'Almirah',
  'Dressing Table',
  'Other Furniture',
];

export const WARRANTY_OPTIONS: Array<{ months: number; label: string }> = [
  { months: 0, label: 'No Warranty (0 Months)' },
  { months: 6, label: '6 Months' },
  { months: 12, label: '1 Year (12 Months)' },
  { months: 24, label: '2 Years (24 Months)' },
  { months: 36, label: '3 Years (36 Months)' },
  { months: 60, label: '5 Years (60 Months)' },
  { months: 120, label: '10 Years (120 Months)' },
  { months: 180, label: '15 Years (180 Months)' },
  { months: 216, label: '18 Years (216 Months)' },
  { months: 240, label: '20 Years (240 Months)' },
  { months: 300, label: '25 Years (300 Months)' },
];

const DEFAULT_OTHER_ITEM_TITLES: Record<OtherProductCategory, string> = {
  'Dining Table': '6-Seater Solid Teak Dining Table',
  Almirah: '3-Door Solid Wood Almirah',
  'Dressing Table': 'Modern Mirror Dressing Table with Stool',
  'Other Furniture': 'Custom Showroom Furniture Item',
};

const DEFAULT_OTHER_ITEM_DESCRIPTIONS: Record<OtherProductCategory, string> = {
  'Dining Table': 'Dimensions, top material, polish finish, and dining chair count',
  Almirah: 'Door count, internal shelves/drawers, mirror option, and polish',
  'Dressing Table': 'Mirror design, storage drawers, polish, and stool option',
  'Other Furniture': 'Dimensions, material, finish color, and customer specifications',
};

export function createOtherProductItem(
  category: OtherProductCategory = 'Dining Table',
  overrides: Partial<OtherProductItem> = {}
): OtherProductItem {
  const referredByStaffId = overrides.referredByStaffId?.trim() || undefined;
  const referredByStaffName = referredByStaffId
    ? overrides.referredByStaffName?.trim() || undefined
    : undefined;
  return {
    id: `other-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    category,
    productName: overrides.productName ?? DEFAULT_OTHER_ITEM_TITLES[category],
    description: overrides.description ?? '',
    quantity: Math.max(1, Number(overrides.quantity) || 1),
    unitPrice: Math.max(0, Number(overrides.unitPrice) || 0),
    warrantyMonths: typeof overrides.warrantyMonths === 'number' ? overrides.warrantyMonths : 0,
    referredByStaffId,
    referredByStaffName,
    drawingDataUrl: overrides.drawingDataUrl,
    referenceImageName: overrides.referenceImageName,
    referenceImageDataUrl: overrides.referenceImageDataUrl,
    referencePhotos: overrides.referencePhotos,
    acknowledged: Boolean(overrides.acknowledged),
    customerSignatureDataUrl: overrides.customerSignatureDataUrl,
    staffSignatureDataUrl: overrides.staffSignatureDataUrl,
    mediaPaths: overrides.mediaPaths,
    signDate: overrides.signDate || '',
    deliveryStatus: overrides.deliveryStatus || 'Pending',
    actualDeliveryDate: overrides.actualDeliveryDate,
    deliveryNote: overrides.deliveryNote,
  };
}

export function createOtherProductItemFromTemplate(template: ProductTemplate): OtherProductItem {
  const category: OtherProductCategory = template.otherCategory || 'Other Furniture';
  const descParts = [template.productType, template.dimensions, template.material, template.defaultFabric]
    .map((p) => (p || '').trim())
    .filter(Boolean);
  return createOtherProductItem(category, {
    productName: template.name,
    description: descParts.join(' · '),
    unitPrice: template.basePrice,
    warrantyMonths: template.warrantyMonths,
    quantity: 1,
  });
}

export function getAuthorizedReferringStaff(params: {
  staff: StaffMember[];
  role: UserRole;
  activeShowroomCode: string;
  invoiceShowroomCode?: string;
}): StaffMember[] {
  const { staff, role, activeShowroomCode, invoiceShowroomCode } = params;
  const preferredShowroom = invoiceShowroomCode || activeShowroomCode;

  if (role === 'staff') {
    return staff
      .filter(
        (member) =>
          member.status === 'Active' &&
          member.appRole === 'staff' &&
          member.showroomCode === activeShowroomCode
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  return staff
    .filter((member) => member.status === 'Active')
    .sort((a, b) => {
      const aPreferred = a.showroomCode === preferredShowroom ? 0 : 1;
      const bPreferred = b.showroomCode === preferredShowroom ? 0 : 1;
      if (aPreferred !== bPreferred) return aPreferred - bPreferred;
      if (a.showroomCode !== b.showroomCode) {
        return a.showroomCode.localeCompare(b.showroomCode);
      }
      return a.name.localeCompare(b.name);
    });
}

export function resolveStaffReferenceSelection(
  staffId: string,
  authorizedStaff: StaffMember[]
): { referredByStaffId?: string; referredByStaffName?: string } {
  const trimmedId = staffId.trim();
  if (!trimmedId) {
    return { referredByStaffId: undefined, referredByStaffName: undefined };
  }
  const matched = authorizedStaff.find((member) => member.id === trimmedId);
  if (!matched) {
    return { referredByStaffId: undefined, referredByStaffName: undefined };
  }
  return {
    referredByStaffId: matched.id,
    referredByStaffName: matched.name,
  };
}

export function validateOtherItemsStaffReferences(
  items: OtherProductItem[],
  existingItems: OtherProductItem[] | undefined,
  authorizedStaff: StaffMember[]
): { ok: true } | { ok: false; error: string } {
  const authorizedIds = new Set(authorizedStaff.map((member) => member.id));
  const existingById = new Map((existingItems || []).map((item) => [item.id, item]));

  for (const item of items) {
    const selectedId = item.referredByStaffId?.trim();
    if (!selectedId) continue;

    if (authorizedIds.has(selectedId)) continue;

    const preserved = existingById.get(item.id);
    if (preserved && preserved.referredByStaffId === selectedId) {
      continue;
    }

    return {
      ok: false,
      error: `Staff reference "${item.referredByStaffName || selectedId}" on ${
        item.productName || item.category
      } is not authorized for this showroom or role.`,
    };
  }

  return { ok: true };
}

export function formatOtherItemStaffReference(
  item: Pick<OtherProductItem, 'referredByStaffId' | 'referredByStaffName'>
): string | null {
  const name = (item.referredByStaffName || '').trim();
  return name ? name : null;
}

export function getOtherProductDescriptionPlaceholder(category: OtherProductCategory): string {
  return DEFAULT_OTHER_ITEM_DESCRIPTIONS[category];
}

export function computeOtherProductItemTotal(item: Pick<OtherProductItem, 'quantity' | 'unitPrice'>): number {
  return Math.max(0, Number(item.unitPrice) || 0) * Math.max(1, Number(item.quantity) || 1);
}

export function getEffectiveWarrantyMonths(item: OrderForm | OtherProductItem): number {
  if (typeof item.warrantyMonths === 'number' && Number.isFinite(item.warrantyMonths)) {
    return Math.max(0, Math.round(item.warrantyMonths));
  }
  return 'formType' in item ? 24 : 0;
}

export function formatWarrantyLabel(months: number): string {
  return formatWarrantyPeriodText(months);
}

export function countInvoiceProductLines(
  invoice: Pick<Invoice, 'forms' | 'otherItems'>
): {
  beds: number;
  sofas: number;
  others: number;
  totalLines: number;
  totalUnits: number;
} {
  let beds = 0;
  let sofas = 0;
  let totalUnits = 0;

  for (const f of invoice.forms || []) {
    if (f.formType === 'bed') beds += 1;
    else if (f.formType === 'sofa') sofas += 1;
    totalUnits += Math.max(1, Number(f.quantity) || 1);
  }

  const otherList = invoice.otherItems || [];
  const others = otherList.length;
  for (const item of otherList) {
    totalUnits += Math.max(1, Number(item.quantity) || 1);
  }

  return {
    beds,
    sofas,
    others,
    totalLines: beds + sofas + others,
    totalUnits,
  };
}

export function formatInvoiceItemsSummary(invoice: Pick<Invoice, 'forms' | 'otherItems'>): string {
  const { beds, sofas, others } = countInvoiceProductLines(invoice);
  const parts: string[] = [];
  if (beds > 0) parts.push(`${beds} Bed${beds === 1 ? '' : 's'}`);
  if (sofas > 0) parts.push(`${sofas} Sofa${sofas === 1 ? '' : 's'}`);
  if (others > 0) parts.push(`${others} Other Item${others === 1 ? '' : 's'}`);
  return parts.length > 0 ? parts.join(' · ') : 'No Products';
}
