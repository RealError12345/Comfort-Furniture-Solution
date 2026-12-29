/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FurnitureArt } from './components/Motion';
import React, { Suspense, lazy, useEffect } from 'react';
import { isNativeApp } from './utils/native';
import { FileText, Loader2, Pencil, Printer, ReceiptText, Share2, X } from 'lucide-react';
import { LoginPreviewScreen } from './components/LoginPreviewScreen';
import { openDocumentPreview, withPlannedAdvance } from './components/documents/documentStore';
import { AppProvider, canAccessShowroomInvoice, useApp } from './context/AppContext';
import { hasOtherItemSoAttachments } from './utils/formSpecSummary';
import { getEffectiveReferencePhotos } from './utils/referencePhotos';
import { validateBangladeshiPhone } from './utils/phone';

const DocumentPreviewHost = lazy(() =>
  import('./components/documents/DocumentPreviewHost').then((m) => ({ default: m.DocumentPreviewHost }))
);
const PrintableA4Document = lazy(() =>
  import('./components/PrintableDocuments').then((m) => ({ default: m.PrintableA4Document }))
);
const Thermal80mmReceipt = lazy(() =>
  import('./components/PrintableDocuments').then((m) => ({ default: m.Thermal80mmReceipt }))
);
const AdminDashboardView = lazy(() =>
  import('./views/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }))
);
const FactoryNoticesView = lazy(() =>
  import('./views/FactoryNoticesView').then((m) => ({ default: m.FactoryNoticesView }))
);
const FactoryDashboardView = lazy(() =>
  import('./views/FactoryDashboardView').then((m) => ({ default: m.FactoryDashboardView }))
);
const DailyNoticesPanel = lazy(() =>
  import('./components/DailyNoticesPanel').then((m) => ({ default: m.DailyNoticesPanel }))
);
const AppShellLazy = lazy(() =>
  import('./components/AppShell').then((m) => ({ default: m.AppShell }))
);
const BedOrderFormView = lazy(() =>
  import('./views/BedOrderFormView').then((m) => ({ default: m.BedOrderFormView }))
);
const AnalyticsView = lazy(() =>
  import('./views/AnalyticsView').then((m) => ({ default: m.AnalyticsView }))
);
const DocumentCenterView = lazy(() =>
  import('./views/DocumentCenterView').then((m) => ({ default: m.DocumentCenterView }))
);
const CreateInvoiceView = lazy(() =>
  import('./views/CreateInvoiceView').then((m) => ({ default: m.CreateInvoiceView }))
);
const InvoiceDetailView = lazy(() =>
  import('./views/InvoiceDetailView').then((m) => ({ default: m.InvoiceDetailView }))
);
const ActivityHistoryView = lazy(() =>
  import('./views/SecondaryViews').then((m) => ({ default: m.ActivityHistoryView }))
);
const CompanySettingsView = lazy(() =>
  import('./views/SecondaryViews').then((m) => ({ default: m.CompanySettingsView }))
);
const CustomersView = lazy(() =>
  import('./views/SecondaryViews').then((m) => ({ default: m.CustomersView }))
);
const DeliveryStatusView = lazy(() =>
  import('./views/SecondaryViews').then((m) => ({ default: m.DeliveryStatusView }))
);
const InvoicesListView = lazy(() =>
  import('./views/SecondaryViews').then((m) => ({ default: m.InvoicesListView }))
);
const PaymentsView = lazy(() =>
  import('./views/SecondaryViews').then((m) => ({ default: m.PaymentsView }))
);
const ProductCatalogueView = lazy(() =>
  import('./views/SecondaryViews').then((m) => ({ default: m.ProductCatalogueView }))
);
const ShowroomManagementView = lazy(() =>
  import('./views/ShowroomManagementView').then((m) => ({ default: m.ShowroomManagementView }))
);
const AttendanceView = lazy(() =>
  import('./views/AttendanceView').then((m) => ({ default: m.AttendanceView }))
);
const ServiceChargesView = lazy(() =>
  import('./views/ServiceChargesView').then((m) => ({ default: m.ServiceChargesView }))
);
const SofaOrderFormView = lazy(() =>
  import('./views/SofaOrderFormView').then((m) => ({ default: m.SofaOrderFormView }))
);
const StaffDashboardView = lazy(() =>
  import('./views/StaffDashboardView').then((m) => ({ default: m.StaffDashboardView }))
);
const StaffManagementView = lazy(() =>
  import('./views/StaffManagementView').then((m) => ({ default: m.StaffManagementView }))
);
const WarrantyDashboardView = lazy(() =>
  import('./views/WarrantyDashboardView').then((m) => ({ default: m.WarrantyDashboardView }))
);
const WarrantyManagementView = lazy(() =>
  import('./views/WarrantyManagementView').then((m) => ({ default: m.WarrantyManagementView }))
);

const PrintOverlay: React.FC = () => {
  const {
    role,
    activeShowroom,
    printModal,
    setPrintModal,
    invoices,
    showrooms,
    editingInvoice,
    openInvoiceDraft,
    openInvoiceDetail,
    setActiveSection,
  } = useApp();

  useEffect(() => {
    if (!printModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPrintModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [printModal, setPrintModal]);

  if (!printModal) return null;

  const invoice = withPlannedAdvance(invoices.find((i) => i.id === printModal.invoiceId));
  if (!invoice) return null;

  const showroom = showrooms.find((s) => s.code === invoice.showroomCode);
  const payment = printModal.receiptId
    ? invoice.payments.find((p) => p.id === printModal.receiptId)
    : invoice.payments[0];

  const canEditThisInvoice =
    !invoice.voided && canAccessShowroomInvoice(role, activeShowroom.code, invoice.showroomCode);

  const handleBackToEdit = () => {
    const returnToEdit = printModal.returnSection === 'create-invoice';
    setPrintModal(null);
    if (returnToEdit && editingInvoice && editingInvoice.id === invoice.id) {
      setActiveSection('create-invoice');
    } else {
      openInvoiceDraft(invoice.id);
    }
  };

  const handleCloseToInvoice = () => {
    const returnSection = printModal.returnSection;
    setPrintModal(null);
    if (returnSection === 'create-invoice' && editingInvoice && editingInvoice.id === invoice.id) {
      setActiveSection('create-invoice');
    } else if (!returnSection) {
      openInvoiceDetail(invoice.id);
    }
  };

  const titleLabel =
    printModal.type === 'thermal-80mm'
      ? `80mm Thermal Receipt · ${invoice.invoiceNo}`
      : printModal.type === 'a4-financial'
      ? `Financial Invoice A4 Preview · ${invoice.invoiceNo}`
      : `Complete A4 Invoice Preview · ${invoice.invoiceNo}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={titleLabel}
      className="print-overlay-root fixed inset-0 z-50 bg-scrim/70 backdrop-blur-[2px] overflow-y-auto print:static print:bg-white print:backdrop-blur-none print:overflow-visible"
    >
      {/* Toolbar */}
      <div className="sticky top-0 z-10 bg-surface/95 backdrop-blur-md border-b border-outline-variant px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3 no-print shadow-[var(--shadow-sm)]">
        <div className="flex items-center gap-3 min-w-0">
          {printModal.type === 'thermal-80mm' ? (
            <ReceiptText className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
          ) : (
            <FileText className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <p className="font-display text-[14px] font-semibold text-on-surface truncate">{titleLabel}</p>
            <p className="text-[12px] text-on-surface-variant truncate">
              {printModal.type === 'thermal-80mm'
                ? 'Formatted for 80mm POS thermal printers'
                : printModal.type === 'a4-financial'
                ? 'Financial A4 sheet only (excludes order forms and Terms & Conditions)'
                : (() => {
                    const otherWithSo = (invoice.otherItems || []).filter(hasOtherItemSoAttachments);
                    const formPages = invoice.forms.length + otherWithSo.length;
                    const photoSheetCount =
                      invoice.forms.reduce(
                        (s, f) => s + Math.ceil(getEffectiveReferencePhotos(f).filter((p) => Boolean(p.dataUrl)).length / 2),
                        0
                      ) +
                      otherWithSo.reduce(
                        (s, o) => s + Math.ceil(getEffectiveReferencePhotos(o).filter((p) => Boolean(p.dataUrl)).length / 2),
                        0
                      );
                    const totalCount = 2 + formPages + photoSheetCount;
                    return `Complete ${totalCount}-page A4 package (Financial + ${formPages} Form${formPages === 1 ? '' : 's'}${photoSheetCount > 0 ? ` + ${photoSheetCount} Photo Sheet${photoSheetCount === 1 ? '' : 's'}` : ''} + 1 Terms & Conditions)`;
                  })()}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEditThisInvoice && printModal.type !== 'thermal-80mm' && (
            <button
              type="button"
              onClick={handleBackToEdit}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-primary-border bg-primary-container text-on-primary-container text-[13px] font-semibold hover:bg-primary-container-high transition-colors"
            >
              <Pencil className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
              Back to Edit
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              openDocumentPreview(
                printModal.type === 'thermal-80mm' && payment
                  ? { kind: 'receipt', invoiceId: invoice.id, paymentId: payment.id }
                  : { kind: invoice.status === 'Finalized' ? 'invoice' : 'quotation', invoiceId: invoice.id }
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-outline bg-surface text-on-surface text-[13px] font-semibold hover:bg-surface-container-low transition-colors"
          >
            <Share2 className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
            PDF &amp; share
          </button>
          {!isNativeApp() && <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-on-solid text-[13px] font-semibold hover:bg-primary-hover shadow-[var(--shadow-sm)] transition-colors"
          >
            <Printer className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
            Print / Save as PDF
          </button>}
          <button
            type="button"
            onClick={handleCloseToInvoice}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-outline bg-surface text-on-surface text-[13px] font-semibold hover:bg-surface-container-low transition-colors"
          >
            <X className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
            {printModal.returnSection === 'create-invoice' ? 'Close Preview' : 'Back to Invoice'}
          </button>
        </div>
      </div>

      {/* Document Sheet Container */}
      <div className="p-4 sm:p-8 print:p-0">
        {printModal.type === 'thermal-80mm' ? (
          <Thermal80mmReceipt invoice={invoice} payment={payment} />
        ) : (
          <PrintableA4Document
            invoice={invoice}
            showroom={showroom}
            financialOnly={printModal.type === 'a4-financial'}
          />
        )}
      </div>
    </div>
  );
};

const UnsavedChangesDialog: React.FC = () => {
  const {
    pendingLeaveConfirm,
    setPendingLeaveConfirm,
    discardUnsavedAndProceed,
    editingInvoice,
    saveInvoice,
    showToast,
  } = useApp();

  if (!pendingLeaveConfirm) return null;

  const handleSaveAndProceed = async () => {
    if (!editingInvoice) {
      discardUnsavedAndProceed();
      return;
    }
    if (!editingInvoice.customerName.trim()) {
      showToast('Customer name is required before saving.');
      setPendingLeaveConfirm(null);
      return;
    }
    const phoneCheck = validateBangladeshiPhone(editingInvoice.customerPhone);
    if (!phoneCheck.valid) {
      showToast(phoneCheck.error || 'Enter a valid Bangladeshi mobile number before saving.');
      setPendingLeaveConfirm(null);
      return;
    }
    const saved = await saveInvoice(editingInvoice, editingInvoice.status === 'Finalized');
    if (!saved) {
      setPendingLeaveConfirm(null);
      return;
    }
    const action = pendingLeaveConfirm.onProceed;
    setPendingLeaveConfirm(null);
    action();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Unsaved invoice changes warning"
      className="fixed inset-0 z-50 bg-scrim/45 backdrop-blur-[2px] flex items-center justify-center p-4 no-print"
    >
      <div className="bg-surface border border-outline-variant rounded-2xl cf-pop max-w-md w-full max-h-[90vh] overflow-y-auto p-6 shadow-[var(--shadow-lg)] flex flex-col gap-4">
        <div>
          <h2 className="font-display text-[16px] font-semibold text-on-surface">
            Unsaved Invoice Changes
          </h2>
          <p className="text-[13px] text-tertiary mt-1.5 leading-relaxed">
            You have unsaved edits on{' '}
            <span className="font-mono font-semibold text-on-surface">
              {editingInvoice?.invoiceNo || 'this invoice'}
            </span>
            . Save your changes before leaving, or discard them?
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-outline-variant">
          <button
            type="button"
            onClick={() => setPendingLeaveConfirm(null)}
            className="px-3.5 py-2 rounded-xl border border-outline bg-surface text-on-surface text-[12.5px] font-semibold hover:bg-surface-container-low"
          >
            Keep Editing
          </button>
          <button
            type="button"
            onClick={discardUnsavedAndProceed}
            className="px-3.5 py-2 rounded-xl border border-error-border bg-error-container text-error text-[12.5px] font-semibold hover:bg-error-container"
          >
            Discard Changes
          </button>
          <button
            type="button"
            onClick={handleSaveAndProceed}
            className="px-4 py-2 rounded-xl bg-primary text-on-solid text-[12.5px] font-semibold hover:bg-primary-hover"
          >
            Save &amp; Continue
          </button>
        </div>
      </div>
    </div>
  );
};

const AuthLoadingScreen: React.FC = () => (
  <div
    role="status"
    aria-live="polite"
    className="min-h-screen bg-background flex flex-col items-center justify-center gap-3 text-tertiary"
  >
    <FurnitureArt />
    <p className="text-[13px] font-medium">Verifying your session...</p>
  </div>
);

const AppRouter: React.FC = () => {
  const {
    activeSection,
    role,
    printModal,
    authStatus,
    authUser,
    dataLoading,
    dataError,
    refreshWorkspaceData,
    invoices,
    factoryOrders,
  } = useApp();

  // Hold rendering until the Supabase session has been checked, so neither the login page
  // nor a dashboard flashes while authentication is loading.
  if (authStatus === 'loading') {
    return <AuthLoadingScreen />;
  }

  // No dashboard renders without a verified Supabase user + staff_profiles record.
  if (authStatus !== 'authenticated' || !authUser) {
    return <LoginPreviewScreen />;
  }

  if (dataLoading && invoices.length === 0 && factoryOrders.length === 0) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="min-h-screen bg-background flex flex-col items-center justify-center gap-3 text-tertiary"
      >
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
        <p className="text-[13px] font-medium">Loading showroom records from Supabase...</p>
      </div>
    );
  }

  if (dataError && invoices.length === 0 && factoryOrders.length === 0) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="max-w-md rounded-2xl border border-error-border bg-surface p-6 shadow-[var(--shadow-md)] space-y-3">
          <h2 className="text-[16px] font-semibold text-on-surface">Unable to load Supabase records</h2>
          <p className="text-[13px] text-on-surface-variant">{dataError}</p>
          <button
            type="button"
            onClick={() => void refreshWorkspaceData()}
            className="px-4 py-2 rounded-xl bg-primary text-on-solid text-[13px] font-semibold hover:bg-primary-hover transition-colors"
          >
            Retry connection
          </button>
        </div>
      </div>
    );
  }

  const renderSection = () => {
    if (role === 'factory_manager') {
      return activeSection === 'factory-notices' ? <FactoryNoticesView /> : <FactoryDashboardView />;
    }

    switch (activeSection) {
      case 'dashboard':
        return role === 'admin' ? <AdminDashboardView /> : <StaffDashboardView />;
      case 'production-overview':
        return role === 'admin' ? <FactoryDashboardView /> : <StaffDashboardView />;
      case 'daily-notices':
        return (
          <AppShellLazy
            headerContent={
              <div className="min-w-0">
                <h1 className="font-display text-[19px] font-semibold text-on-surface truncate">
                  Daily Operations Notices
                </h1>
                <p className="text-[12.5px] text-on-surface-variant truncate">
                  {role === 'admin'
                    ? 'All branches delivery schedules, measurement requests, and complaints'
                    : 'Your assigned showroom daily schedule and operations'}
                </p>
              </div>
            }
          >
            <div className="px-4 py-6 lg:px-8 lg:py-8 max-w-[1440px] mx-auto">
              <DailyNoticesPanel />
            </div>
          </AppShellLazy>
        );
      case 'invoices':
        return <InvoicesListView />;
      case 'create-invoice':
        return <CreateInvoiceView />;
      case 'invoice-detail':
        return <InvoiceDetailView />;
      case 'bed-form':
        return <BedOrderFormView />;
      case 'sofa-form':
        return <SofaOrderFormView />;
      case 'showrooms':
        return role === 'admin' ? <ShowroomManagementView /> : <StaffDashboardView />;
      case 'staff':
        return role === 'admin' ? <StaffManagementView /> : <StaffDashboardView />;
      case 'customers':
        return <CustomersView />;
      case 'catalogue':
        return <ProductCatalogueView />;
      case 'payments':
        return <PaymentsView />;
      case 'documents':
        return <DocumentCenterView />;
      case 'deliveries':
        return <DeliveryStatusView />;
      case 'warranty-dashboard':
        return <WarrantyDashboardView />;
      case 'warranty':
        return <WarrantyManagementView />;
      case 'service-charges':
        return <ServiceChargesView />;
      case 'attendance':
        return <AttendanceView />;
      case 'reports':
        return role === 'admin' ? <AnalyticsView /> : <StaffDashboardView />;
      case 'activity':
        return role === 'admin' ? <ActivityHistoryView /> : <StaffDashboardView />;
      case 'settings':
        return role === 'admin' ? <CompanySettingsView /> : <StaffDashboardView />;
      default:
        return role === 'admin' ? <AdminDashboardView /> : <StaffDashboardView />;
    }
  };

  return (
    <Suspense fallback={<AuthLoadingScreen />}>
      <div className={printModal ? 'no-print' : undefined}>{renderSection()}</div>
      <PrintOverlay />
      <DocumentPreviewHost />
      <UnsavedChangesDialog />
    </Suspense>
  );
};

export default function App() {
  return (
    <AppProvider>
      <AppRouter />
    </AppProvider>
  );
}
