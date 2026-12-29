import React, { useMemo, useState } from 'react';
import {
  BedDouble,
  CheckCircle2,
  ClipboardCheck,
  Factory,
  History,
  MapPin,
  Package,
  Phone,
  Search,
  Sofa,
  Store,
  Truck,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import {
  DeliveryStatusPill,
  ProductionProgressTrack,
  ProductionStatusPill,
} from '../components/ProductionTracker';
import { ReferencePhotosManager } from '../components/ReferencePhotosManager';
import {
  Button,
  CodeChip,
  EmptyState,
  Field,
  HeaderBar,
  Modal,
  PageContainer,
  SelectField,
  StatCard,
  StatGrid,
  inputCls,
  textareaCls,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { formatShortDate } from '../data/seedData';
import { BedOrderForm, FactoryOrder, ProductionStatus, SofaOrderForm } from '../types';
import { getBedSpecLines, getSofaSpecLines } from '../utils/formSpecSummary';
import {
  PRODUCTION_STAGES,
  getProductionLockReason,
  getSelectableProductionStages,
  hasProductionNote,
} from '../utils/productionStatus';

/**
 * Factory Manager Production Console (also serves Admin's non-financial Production Overview).
 * Zero financial columns (no prices, totals, discounts, VAT, or payments) are ever read or rendered
 * when used by a Factory Manager account.
 */
export const FactoryDashboardView: React.FC = () => {
  const { role, factoryOrders, invoices, showrooms, updateProductionStatus, showToast } = useApp();

  // For Factory Managers, source strictly from non-financial rpc_get_factory_orders().
  // For Admin Production Overview, project existing non-financial fields cleanly.
  const allOrders: FactoryOrder[] = useMemo(() => {
    if (role === 'factory_manager') return factoryOrders;
    const srByCode = new Map(showrooms.map((s) => [s.code, s]));
    return invoices
      .filter((inv) => inv.status === 'Finalized' && !inv.voided)
      .map((inv) => ({
        id: inv.id,
        invoiceNo: inv.invoiceNo,
        showroomId: srByCode.get(inv.showroomCode)?.id || '',
        showroomCode: inv.showroomCode,
        showroomName: srByCode.get(inv.showroomCode)?.name || inv.showroomCode,
        salespersonName: inv.staffName,
        invoiceDate: inv.invoiceDate,
        expectedDeliveryDate: inv.expectedDeliveryDate,
        actualDeliveryDate: inv.actualDeliveryDate,
        deliveryTime: inv.deliveryTime,
        deliveryStatus: inv.deliveryStatus,
        deliveryNotes: inv.deliveryNotes || '',
        productionStatus: inv.productionStatus || 'Not Started',
        productionUpdatedAt: inv.productionUpdatedAt,
        productionUpdatedByName: inv.productionUpdatedBy,
        productionNote: inv.productionNote || '',
        customerName: inv.customerName,
        customerPhone: inv.customerPhone,
        customerAddress: inv.customerAddress,
        customerEmail: inv.customerEmail,
        additionalDetails: inv.additionalDetails,
        forms: inv.forms,
        otherItems: inv.otherItems || [],
        productionLogs: inv.productionLogs || [],
      }));
  }, [role, factoryOrders, invoices, showrooms]);

  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ProductionStatus>('ALL');
  const [selectedOrder, setSelectedOrder] = useState<FactoryOrder | null>(null);
  const [updateModalOrder, setUpdateModalOrder] = useState<FactoryOrder | null>(null);
  const [nextStatus, setNextStatus] = useState<ProductionStatus>('In Progress');
  const [statusNote, setStatusNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const uniqueBranches = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of allOrders) {
      if (o.showroomCode) map.set(o.showroomCode, o.showroomName || o.showroomCode);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [allOrders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allOrders.filter((o) => {
      if (branchFilter !== 'ALL' && o.showroomCode !== branchFilter) return false;
      if (statusFilter !== 'ALL' && o.productionStatus !== statusFilter) return false;
      if (!q) return true;
      const productHaystack = [
        ...o.forms.map((f) => `${f.productName} ${f.productType}`),
        ...o.otherItems.map((i) => `${i.productName} ${i.category}`),
      ]
        .join(' ')
        .toLowerCase();
      return (
        o.invoiceNo.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        o.showroomCode.toLowerCase().includes(q) ||
        productHaystack.includes(q)
      );
    });
  }, [allOrders, branchFilter, statusFilter, search]);

  const counts = useMemo(
    () => ({
      total: allOrders.length,
      notStarted: allOrders.filter((o) => o.productionStatus === 'Not Started').length,
      inProgress: allOrders.filter((o) => o.productionStatus === 'In Progress').length,
      completed: allOrders.filter((o) => o.productionStatus === 'Completed').length,
      readyForDelivery: allOrders.filter(
        (o) => o.productionStatus === 'Completed' && o.deliveryStatus !== 'Delivered'
      ).length,
    }),
    [allOrders]
  );

  const openStatusModal = (order: FactoryOrder) => {
    const lock = getProductionLockReason(order, role);
    if (lock) {
      showToast(lock);
      return;
    }
    setUpdateModalOrder(order);
    setNextStatus(order.productionStatus === 'Not Started' ? 'In Progress' : 'Completed');
    setStatusNote('');
  };

  const handleConfirmUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!updateModalOrder || submitting || !hasProductionNote(statusNote)) return;
    setSubmitting(true);
    try {
      const ok = await updateProductionStatus(updateModalOrder.id, nextStatus, statusNote);
      if (ok) setUpdateModalOrder(null);
    } finally {
      setSubmitting(false);
    }
  };

  const liveDetailOrder = selectedOrder
    ? allOrders.find((o) => o.id === selectedOrder.id) || selectedOrder
    : null;

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title={role === 'admin' ? 'Production Overview' : 'Factory Production Board'}
          subtitle={
            role === 'admin'
              ? 'Cross-branch factory progress, production history, and manual status overrides'
              : 'All showroom Sales Orders · Specifications & production reference photos only'
          }
        />
      }
    >
      <PageContainer>
        <StatGrid cols={4}>
          <StatCard
            label="Total Production Orders"
            value={counts.total}
            hint="All active finalized orders"
            icon={Factory}
            onClick={() => setStatusFilter('ALL')}
          />
          <StatCard
            label="Not Started"
            value={counts.notStarted}
            hint="Waiting for factory start"
            icon={ClipboardCheck}
            tone="error"
            onClick={() => setStatusFilter('Not Started')}
          />
          <StatCard
            label="In Progress"
            value={counts.inProgress}
            hint="Currently manufacturing"
            icon={History}
            tone="warning"
            onClick={() => setStatusFilter('In Progress')}
          />
          <StatCard
            label="Completed"
            value={counts.completed}
            hint={`${counts.readyForDelivery} awaiting delivery`}
            icon={CheckCircle2}
            tone="success"
            onClick={() => setStatusFilter('Completed')}
          />
        </StatGrid>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[230px]">
            <Search className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice no, customer, branch, or product..."
              className={`${inputCls} pl-9`}
            />
          </div>
          <SelectField
            wrapperClassName="w-full sm:w-52"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
          >
            <option value="ALL">All showrooms</option>
            {uniqueBranches.map(([code, name]) => (
              <option key={code} value={code}>
                {code} · {name}
              </option>
            ))}
          </SelectField>
          <SelectField
            wrapperClassName="w-full sm:w-48"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ProductionStatus)}
          >
            <option value="ALL">All production statuses</option>
            {PRODUCTION_STAGES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </SelectField>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="saas-card">
            <EmptyState
              icon={Factory}
              title="No matching production orders"
              description="Clear a filter or search term to view finalized showroom orders."
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {filteredOrders.map((order) => {
              const bedCount = order.forms.filter((f) => f.formType === 'bed').length;
              const sofaCount = order.forms.filter((f) => f.formType === 'sofa').length;
              const otherCount = order.otherItems.length;
              return (
                <article
                  key={order.id}
                  className="saas-card saas-card-float p-5 flex flex-col gap-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-[14px] font-semibold text-primary">
                          {order.invoiceNo}
                        </span>
                        <CodeChip>{order.showroomCode}</CodeChip>
                        <ProductionStatusPill status={order.productionStatus} />
                        <DeliveryStatusPill status={order.deliveryStatus} />
                      </div>
                      <p className="text-[14px] font-semibold text-on-surface mt-1.5">
                        {order.customerName}
                      </p>
                      <p className="text-[12px] text-on-surface-variant flex items-center gap-2 flex-wrap mt-0.5">
                        <span className="inline-flex items-center gap-1">
                          <Store className="w-3.5 h-3.5 text-subtle" />
                          {order.showroomName}
                        </span>
                        <span>· Expected Delivery: {formatShortDate(order.expectedDeliveryDate)}</span>
                        {order.deliveryTime && <span>({order.deliveryTime})</span>}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setSelectedOrder(order)}>
                        Specs &amp; Photos
                      </Button>
                      {getProductionLockReason(order, role) ? (
                        <Button size="sm" variant="secondary" disabled title={getProductionLockReason(order, role) || undefined}>
                          {order.deliveryStatus === 'Delivered' ? 'Delivered · Locked' : 'Completed · Locked'}
                        </Button>
                      ) : (
                        <Button size="sm" variant="primary" onClick={() => openStatusModal(order)}>
                          Update Status
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Clickable 3-Stage Horizontal Progress Indicator */}
                  <ProductionProgressTrack
                    invoiceNo={order.invoiceNo}
                    status={order.productionStatus}
                    updatedAt={order.productionUpdatedAt}
                    updatedBy={order.productionUpdatedByName}
                    note={order.productionNote}
                    logs={order.productionLogs}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-on-surface-variant border-t border-outline-variant pt-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      {bedCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container text-on-surface font-medium">
                          <BedDouble className="w-3.5 h-3.5 text-primary" /> {bedCount} Bed
                        </span>
                      )}
                      {sofaCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container text-on-surface font-medium">
                          <Sofa className="w-3.5 h-3.5 text-primary" /> {sofaCount} Sofa
                        </span>
                      )}
                      {otherCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container text-on-surface font-medium">
                          <Package className="w-3.5 h-3.5 text-primary" /> {otherCount} Other
                        </span>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 truncate">
                      <Truck className="w-3.5 h-3.5 text-subtle" />
                      Delivery stays separate from Factory status
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </PageContainer>

      {/* Production Update Modal */}
      {updateModalOrder && (
        <Modal
          size="sm"
          icon={Factory}
          title={`Update Production Status · ${updateModalOrder.invoiceNo}`}
          description={`${updateModalOrder.showroomName} · ${updateModalOrder.customerName} (Delivery status remains untouched)`}
          onClose={() => setUpdateModalOrder(null)}
          footer={
            <>
              <Button onClick={() => setUpdateModalOrder(null)}>Cancel</Button>
              <Button
                type="submit"
                form="update-prod-form"
                variant="primary"
                disabled={submitting || !hasProductionNote(statusNote)}
              >
                {submitting ? 'Saving...' : 'Save Production Update'}
              </Button>
            </>
          }
        >
          <form id="update-prod-form" onSubmit={handleConfirmUpdate} className="flex flex-col gap-3.5">
            <Field label="Production Stage" required>
              <SelectField
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value as ProductionStatus)}
              >
                {getSelectableProductionStages(updateModalOrder, role).map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field
              label={role === 'admin' ? 'Reason / Note for Manual Correction' : 'Progress Note (what is happening at this stage)'}
              required
              hint="Required for every status. Once Completed it cannot go back, and it locks after delivery. Saved in production history and sent to Admin & Showroom Staff."
            >
              <textarea
                rows={3}
                required
                value={statusNote}
                onChange={(e) => setStatusNote(e.target.value)}
                placeholder="e.g. Frame assembly started; headboard fabric verified."
                className={textareaCls}
              />
            </Field>
          </form>
        </Modal>
      )}

      {/* Non-Financial Order Specification & Photos Drawer/Modal */}
      {liveDetailOrder && (
        <Modal
          size="lg"
          icon={ClipboardCheck}
          title={`Production Job Sheet · ${liveDetailOrder.invoiceNo}`}
          description={`${liveDetailOrder.showroomName} · Non-financial specifications & reference photos`}
          onClose={() => setSelectedOrder(null)}
          footer={
            <>
              <Button onClick={() => setSelectedOrder(null)}>Close</Button>
              <Button
                variant="primary"
                disabled={Boolean(getProductionLockReason(liveDetailOrder, role))}
                onClick={() => {
                  const target = liveDetailOrder;
                  setSelectedOrder(null);
                  openStatusModal(target);
                }}
              >
                Update Production Status
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-5 max-h-[70vh] overflow-y-auto pr-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-outline-variant bg-surface-container-low p-3.5 text-[12.5px]">
              <div>
                <p className="font-semibold text-on-surface">{liveDetailOrder.customerName}</p>
                <p className="text-on-surface-variant flex items-center gap-1 mt-0.5">
                  <Phone className="w-3.5 h-3.5" /> {liveDetailOrder.customerPhone}
                </p>
                <p className="text-on-surface-variant flex items-start gap-1 mt-0.5">
                  <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {liveDetailOrder.customerAddress}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-on-surface-variant">
                  <strong>Showroom:</strong> {liveDetailOrder.showroomName} ({liveDetailOrder.showroomCode})
                </p>
                <p className="text-on-surface-variant">
                  <strong>Order Date:</strong> {formatShortDate(liveDetailOrder.invoiceDate)} ·{' '}
                  <strong>Expected Delivery:</strong> {formatShortDate(liveDetailOrder.expectedDeliveryDate)}
                  {liveDetailOrder.deliveryTime ? ` (${liveDetailOrder.deliveryTime})` : ''}
                </p>
                {liveDetailOrder.deliveryNotes && (
                  <p className="text-on-surface-variant">
                    <strong>Delivery Note:</strong> {liveDetailOrder.deliveryNotes}
                  </p>
                )}
              </div>
            </div>

            {liveDetailOrder.additionalDetails &&
              Object.values(liveDetailOrder.additionalDetails).some((v) => Boolean(v && String(v).trim())) && (
                <div className="rounded-xl border border-primary-border/60 bg-primary-container/25 p-3.5 text-[12.5px] space-y-1">
                  <p className="font-semibold text-on-surface">Order Notes &amp; Customer Requests</p>
                  {liveDetailOrder.additionalDetails.customerRequests && (
                    <p><strong>Customer Requests:</strong> {liveDetailOrder.additionalDetails.customerRequests}</p>
                  )}
                  {liveDetailOrder.additionalDetails.specialSpecs && (
                    <p><strong>Special Specs:</strong> {liveDetailOrder.additionalDetails.specialSpecs}</p>
                  )}
                  {liveDetailOrder.additionalDetails.additionalDescriptions && (
                    <p><strong>Descriptions:</strong> {liveDetailOrder.additionalDetails.additionalDescriptions}</p>
                  )}
                  {liveDetailOrder.additionalDetails.agreedModifications && (
                    <p><strong>Agreed Modifications:</strong> {liveDetailOrder.additionalDetails.agreedModifications}</p>
                  )}
                  {liveDetailOrder.additionalDetails.deliveryInstructions && (
                    <p><strong>Delivery Instructions:</strong> {liveDetailOrder.additionalDetails.deliveryInstructions}</p>
                  )}
                </div>
              )}

            {liveDetailOrder.forms.map((form, i) => {
              const specs =
                form.formType === 'bed'
                  ? getBedSpecLines(form as BedOrderForm)
                  : getSofaSpecLines(form as SofaOrderForm);
              return (
                <div key={form.id} className="rounded-xl border border-outline-variant p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {form.formType === 'bed' ? (
                        <BedDouble className="w-4 h-4 text-primary" />
                      ) : (
                        <Sofa className="w-4 h-4 text-primary" />
                      )}
                      <h4 className="text-[14px] font-semibold text-on-surface">
                        #{i + 1} · {form.productTitle || form.productName} (Qty: {form.quantity || 1})
                      </h4>
                    </div>
                    <span className="text-[11.5px] font-semibold px-2 py-0.5 rounded bg-surface-container text-on-surface-variant">
                      {form.readyStock ? 'Ready Stock' : 'Customised Order'}
                    </span>
                  </div>
                  {specs.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[12.5px] bg-surface-container-low/60 rounded-lg p-3">
                      {specs.map((line, lIdx) => (
                        <p key={lIdx} className="text-on-surface-variant">
                          {line}
                        </p>
                      ))}
                    </div>
                  )}
                  {form.description && (
                    <p className="text-[12.5px] text-on-surface">
                      <strong>Description:</strong> {form.description}
                    </p>
                  )}
                  <ReferencePhotosManager
                    photos={form.referencePhotos}
                    legacyImageDataUrl={form.referenceImageDataUrl}
                    legacyImageName={form.referenceImageName}
                    readOnly
                  />
                </div>
              );
            })}

            {liveDetailOrder.otherItems.map((item, i) => (
              <div key={item.id} className="rounded-xl border border-outline-variant p-4 flex flex-col gap-3">
                <h4 className="text-[14px] font-semibold text-on-surface">
                  Other Product #{i + 1} · {item.category}: {item.productName} (Qty: {item.quantity})
                </h4>
                {item.description && (
                  <p className="text-[12.5px] text-on-surface-variant">{item.description}</p>
                )}
                <ReferencePhotosManager
                  photos={item.referencePhotos}
                  legacyImageDataUrl={item.referenceImageDataUrl}
                  legacyImageName={item.referenceImageName}
                  readOnly
                />
              </div>
            ))}
          </div>
        </Modal>
      )}
    </AppShell>
  );
};
