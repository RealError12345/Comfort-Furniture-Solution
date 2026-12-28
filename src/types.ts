export type UserRole = 'admin' | 'staff';

export type NavSection =
  | 'dashboard'
  | 'invoices'
  | 'create-invoice'
  | 'invoice-detail'
  | 'bed-form'
  | 'sofa-form'
  | 'showrooms'
  | 'staff'
  | 'customers'
  | 'catalogue'
  | 'payments'
  | 'documents'
  | 'service-charges'
  | 'deliveries'
  | 'notices'
  | 'warranty-dashboard'
  | 'warranty'
  | 'reports'
  | 'activity'
  | 'settings';

export interface Showroom {
  id: string;
  code: string;
  name: string;
  subtitle: string;
  address: string;
  phone: string;
  email: string;
  status: 'Active' | 'Inactive';
  nextSequence: number;
  monthlyTarget?: number;
  updatedAtIso?: string;
}

export interface StaffMember {
  id: string;
  name: string;
  initials: string;
  username?: string;
  email: string;
  appRole: UserRole;
  roleTitle: string;
  showroomCode: string;
  status: 'Active' | 'Inactive';
  invoicesCreated: number;
  createdAt: string;
  lastLoginAt?: string;
  passwordUpdatedAt?: string;
  lastActive: string;
}

export interface CustomerChange {
  at: string;
  by: string;
  summary: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  normalizedPhone?: string;
  address: string;
  email?: string;
  /** Free-text staff notes (optional; edited from the customer profile). */
  notes?: string;
  /** ISO day the profile was created. Only set for customers created after this field was introduced. */
  createdAt?: string;
  createdBy?: string;
  /** Audit trail of profile edits made in the application (most recent first, capped). */
  changeLog?: CustomerChange[];
  updatedAtIso?: string;
}

export type CustomerEditableField = 'name' | 'phone' | 'address' | 'email' | 'notes';
export type CustomerUpdates = Partial<Pick<Customer, CustomerEditableField>>;

export interface FormMediaPaths {
  drawingPath?: string;
  referenceImagePath?: string;
  customerSignaturePath?: string;
  staffSignaturePath?: string;
}

export interface BedOrderForm {
  id: string;
  formType: 'bed';
  status: 'Completed' | 'Unfinished';
  productType: string;
  productName: string;
  productTitle?: string;
  description?: string;
  additionalSpecs?: string;
  productNotes?: string;
  quantity?: number;
  readyStock: boolean;
  customised: boolean;
  unitPrice: number;
  bedSize: 'KING (7/6 ft)' | 'QUEEN (7/5 ft)' | 'DOUBLE' | 'CUSTOMISED';
  length: string;
  width: string;
  sizeNote: string;
  heightFromFloor: string;
  legHeight: string;
  legType: string;
  bedheadMode: 'STANDARD' | 'CUSTOMISED';
  bedheadHeight: string;
  bedheadThickness: string;
  bedheadDesign: string;
  bedheadSwing: string;
  bedheadWidth: string;
  bedheadOther: string;
  slatMode: 'STANDARD' | 'CUSTOMISED';
  slatHeight: string;
  slatThickness: string;
  slatMattressSpace: string;
  slatOther: string;
  fabricBody: string;
  fabricSeat: string;
  fabricBackCushion: string;
  fabricSmallCushion: string;
  bedStorage: 'YES' | 'NO';
  storageLeft: boolean;
  storageRight: boolean;
  storageLocationNote: string;
  drawingDataUrl?: string;
  referenceImageName?: string;
  referenceImageDataUrl?: string;
  acknowledged: boolean;
  customerSignatureDataUrl?: string;
  staffSignatureDataUrl?: string;
  mediaPaths?: FormMediaPaths;
  signDate: string;
  warrantyMonths?: number;
  deliveryStatus?: 'Pending' | 'Scheduled' | 'Delivered' | 'Overdue';
  actualDeliveryDate?: string;
  deliveryNote?: string;
}

export interface SofaTypeItem {
  key: 'lShape' | 'iShape' | 'threeSeater' | 'twoSeater' | 'oneSeater' | 'customised';
  label: string;
  checked: boolean;
  qty: string;
}

export interface SofaOrderForm {
  id: string;
  formType: 'sofa';
  status: 'Completed' | 'Unfinished';
  productType: string;
  productName: string;
  productTitle?: string;
  description?: string;
  additionalSpecs?: string;
  productNotes?: string;
  quantity?: number;
  readyStock: boolean;
  customised: boolean;
  unitPrice: number;
  seatingConfig: string;
  sofaTypes: SofaTypeItem[];
  sofaDetails: {
    size: string;
    width: string;
    depth: string;
    seat: string;
    note: string;
  };
  divanSpec: {
    length: string;
    width: string;
    position: 'Left' | 'Right';
    corner: string;
    seat: 'Single' | 'Double';
    note: string;
  };
  seaterRows: Array<{ label: string; size: string }>;
  seatHeight: string;
  frameSpec: {
    frameBox: string;
    note: string;
  };
  legSpec: {
    legType: string;
    legHeight: string;
  };
  foamSpec: {
    foamType: 'Foam' | 'Mixed/padding';
    note: string;
  };
  cushionSpec: {
    backPillow: { number: string; size: string; swing: string; filling: string; piping: string; zip: string };
    smallCushion: { number: string; size: string; swing: string; filling: string; piping: string; zip: string };
    extraCushion: { number: string; size: string; swing: string; filling: string; piping: string; zip: string };
    note: string;
  };
  fabricBody: string;
  fabricSeat: string;
  fabricBackPillow: string;
  fabricCushion: string;
  extraNote: string;
  drawingDataUrl?: string;
  referenceImageName?: string;
  referenceImageDataUrl?: string;
  acknowledged: boolean;
  customerSignatureDataUrl?: string;
  staffSignatureDataUrl?: string;
  mediaPaths?: FormMediaPaths;
  signDate: string;
  warrantyMonths?: number;
  deliveryStatus?: 'Pending' | 'Scheduled' | 'Delivered' | 'Overdue';
  actualDeliveryDate?: string;
  deliveryNote?: string;
}

export type OtherProductCategory =
  | 'Dining Table'
  | 'Almirah'
  | 'Dressing Table'
  | 'Other Furniture';

export interface OtherProductItem {
  id: string;
  category: OtherProductCategory;
  productName: string;
  description: string;
  quantity: number;
  unitPrice: number;
  warrantyMonths?: number;
  referredByStaffId?: string;
  referredByStaffName?: string;
  deliveryStatus?: 'Pending' | 'Scheduled' | 'Delivered' | 'Overdue';
  actualDeliveryDate?: string;
  deliveryNote?: string;
}

export type OrderForm = BedOrderForm | SofaOrderForm;

export type PaymentStage = 'Advance' | 'Partial' | 'Additional' | 'Final Settlement';

export interface PaymentRecord {
  id: string;
  receiptNo: string;
  date: string;
  amount: number;
  method: string;
  stage?: PaymentStage;
  note: string;
  recordedBy: string;
}

export interface RevisionEntry {
  date: string;
  note: string;
  actor: string;
}

export interface InvoiceAdditionalDetails {
  customerRequests?: string;
  specialSpecs?: string;
  additionalDescriptions?: string;
  agreedModifications?: string;
  deliveryInstructions?: string;
}

export interface Invoice {
  id: string;
  invoiceNo: string;
  showroomCode: string;
  staffName: string;
  createdBy?: string;
  lastEditedBy?: string;
  lastEditedAt?: string;
  invoiceDate: string;
  expectedDeliveryDate: string;
  actualDeliveryDate?: string;
  deliveryTime?: string;
  deliveryStatus: 'Scheduled' | 'Delivered' | 'Overdue' | 'Pending';
  deliveryNotes?: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerEmail?: string;
  additionalDetails?: InvoiceAdditionalDetails;
  status: 'Draft' | 'Finalized';
  voided?: boolean;
  voidedAt?: string;
  voidedBy?: string;
  voidReason?: string;
  forms: OrderForm[];
  otherItems?: OtherProductItem[];
  deliveryFee: number;
  vatRate: number;
  discount: number;
  payments: PaymentRecord[];
  paymentNotes: string;
  revisionLog: RevisionEntry[];
  updatedAtIso?: string;
}

export type ComplaintStatus =
  | 'New Complaint'
  | 'Accepted / In Progress'
  | 'Completed'
  | 'Rejected';

export type WarrantyCoverageStatus = 'Active' | 'Expired' | 'Not Started';

export type ServicePaymentStatus = 'No Charge' | 'Pending' | 'Partially Paid' | 'Paid';

export type ServiceChargeStatus = 'Unpaid' | 'Partially Paid' | 'Paid';

export interface ServicePaymentEntry {
  id: string;
  amount: number;
  date: string;
  method: string;
  note?: string;
  recordedBy: string;
}

export interface ServiceChargeDetails {
  description: string;
  chargeAmount: number;
  payments: ServicePaymentEntry[];
  updatedBy?: string;
  updatedAt?: string;
}

export interface ServiceChargeRecord {
  id: string;
  complaintId: string;
  customerName: string;
  customerPhone: string;
  invoiceNo: string;
  showroomCode: string;
  productName: string;
  description: string;
  chargeAmount: number;
  amountPaid: number;
  remainingAmount: number;
  paymentStatus: ServiceChargeStatus;
  paymentMethod: string;
  paymentDate: string;
  payments: ServicePaymentEntry[];
  createdBy: string;
  createdDate: string;
  updatedAt: string;
  updatedBy: string;
  dbId?: string;
  dbComplaintId?: string;
  updatedAtIso?: string;
}

export interface WarrantyRecord {
  id: string;
  formId?: string;
  showroom: string;
  customerName: string;
  phone: string;
  address: string;
  invoiceNo: string;
  invoiceDate: string;
  invoicePayment: string;
  productName: string;
  productSpec: string;
  durationMonths: number;
  durationLabel: string;
  deliveryDate: string;
  hasComplaint: boolean;
  complaintDate: string;
  status: ComplaintStatus;
  problemDesc: string;
  inspectionNotes: string;
  rejectionReason: string;
  serviceCharge?: ServiceChargeDetails;
  photos: string[];
  createdBy?: string;
  createdAt?: string;
  acceptedBy?: string;
  acceptedAt?: string;
  updatedBy?: string;
  updatedAt?: string;
  completedBy?: string;
  completedAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  prevClaims: Array<{ date: string; note: string }>;
  activityLog: Array<{ who: string; action: string; time: string }>;
  dbWarrantyId?: string;
  dbComplaintId?: string;
  photoPaths?: string[];
  updatedAtIso?: string;
}

export interface ProductTemplate {
  id: string;
  category: 'bed' | 'sofa' | 'other';
  otherCategory?: OtherProductCategory;
  name: string;
  productType: string;
  dimensions: string;
  material: string;
  defaultFabric: string;
  basePrice: number;
  warrantyMonths: number;
}

export interface ActivityEvent {
  id: string;
  actor: string;
  showroomCode: string;
  type: 'payment' | 'invoice' | 'form' | 'warranty' | 'admin';
  message: string;
  invoiceNo?: string;
  timestamp: string;
}

export interface CompanySettings {
  companyName: string;
  tagline: string;
  defaultVatRate: number;
  headOfficePhone: string;
  headOfficeEmail: string;
  termsVersion: string;
  warrantyNote: string;
}
