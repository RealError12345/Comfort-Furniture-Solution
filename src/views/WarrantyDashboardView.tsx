import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  PlusCircle,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Wallet,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useApp } from '../context/AppContext';
import { formatBDT, formatShortDate } from '../data/seedData';
import { ComplaintStatus } from '../types';
import {
  Button,
  CodeChip,
  EmptyState,
  HeaderBar,
  PageContainer,
  SearchInput,
  SelectField,
  StatCard,
  StatGrid,
  StatusBadge,
  Table,
  TableCard,
  TBody,
  Td,
  THead,
  Th,
  Tone,
} from '../components/ui';
import { formatWarrantyLabel } from '../utils/otherProducts';
import { matchesCustomerSearch } from '../utils/phone';
import {
  COMPLAINT_STATUSES,
  computeServiceChargeSummary,
  computeWarrantyCoverage,
} from '../utils/warranty';

function complaintTone(status: ComplaintStatus): Tone {
  switch (status) {
    case 'New Complaint':
      return 'info';
    case 'Accepted / In Progress':
      return 'warning';
    case 'Completed':
      return 'success';
    case 'Rejected':
      return 'error';
  }
}

export const WarrantyDashboardView: React.FC = () => {
  const {
    role,
    activeShowroom,
    warranties,
    showrooms,
    invoices,
    setActiveSection,
    openWarrantyClaim,
    openInvoiceDetail,
  } = useApp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ComplaintStatus>('ALL');
  const [showroomFilter, setShowroomFilter] = useState('ALL');

  const scopedWarranties = useMemo(() => {
    return warranties.filter((w) => {
      if (role === 'staff' && w.showroom !== activeShowroom.code) return false;
      if (role === 'admin' && showroomFilter !== 'ALL' && w.showroom !== showroomFilter) {
        return false;
      }
      return true;
    });
  }, [warranties, role, activeShowroom.code, showroomFilter]);

  const metrics = useMemo(() => {
    let activeWarranties = 0;
    let expiredWarranties = 0;
    let newComplaints = 0;
    let inProgressComplaints = 0;
    let completedComplaints = 0;
    let servicePendingCount = 0;
    let servicePendingAmount = 0;

    scopedWarranties.forEach((w) => {
      const cov = computeWarrantyCoverage(w.deliveryDate, w.durationMonths);
      if (cov.status === 'Active') activeWarranties += 1;
      if (cov.status === 'Expired') expiredWarranties += 1;

      if (w.hasComplaint) {
        if (w.status === 'New Complaint') newComplaints += 1;
        else if (w.status === 'Accepted / In Progress') inProgressComplaints += 1;
        else if (w.status === 'Completed') completedComplaints += 1;

        const svc = computeServiceChargeSummary(w.serviceCharge);
        if (svc.remainingAmount > 0) {
          servicePendingCount += 1;
          servicePendingAmount += svc.remainingAmount;
        }
      }
    });

    return {
      activeWarranties,
      expiredWarranties,
      newComplaints,
      inProgressComplaints,
      completedComplaints,
      servicePendingCount,
      servicePendingAmount,
    };
  }, [scopedWarranties]);

  const filteredComplaints = useMemo(() => {
    return scopedWarranties.filter((w) => {
      if (!w.hasComplaint) return false;
      if (statusFilter !== 'ALL' && w.status !== statusFilter) return false;
      if (search.trim()) {
        return matchesCustomerSearch(search, {
          name: w.customerName,
          phone: w.phone,
          extra: `${w.id} ${w.invoiceNo} ${w.productName}`,
        });
      }
      return true;
    });
  }, [scopedWarranties, statusFilter, search]);

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title="Warranty"
          badge={<StatusBadge tone="neutral" dot={false}>Internal only</StatusBadge>}
          subtitle={
            role === 'admin'
              ? 'Product warranties and customer complaints across all showrooms'
              : `${activeShowroom.name} (${activeShowroom.code}) warranties and complaints`
          }
          actions={
            <>
              <Button icon={Wallet} onClick={() => setActiveSection('service-charges')}>
                Service charges
              </Button>
              <Button variant="primary" icon={PlusCircle} onClick={() => setActiveSection('warranty')}>
                Manage complaints
              </Button>
            </>
          }
        />
      }
    >
      <PageContainer>
        <StatGrid cols={5}>
          <StatCard label="Active warranties" value={metrics.activeWarranties} hint="Within fixed coverage" icon={ShieldCheck} tone="success" />
          <StatCard label="Expired" value={metrics.expiredWarranties} hint="Past original expiry" icon={ShieldX} tone="neutral" />
          <StatCard label="New complaints" value={metrics.newComplaints} hint="Awaiting review" icon={ShieldAlert} tone="info" />
          <StatCard label="In progress" value={metrics.inProgressComplaints} hint="Accepted for repair" icon={Clock} tone="warning" />
          <StatCard
            label="Service charges due"
            value={formatBDT(metrics.servicePendingAmount, 0)}
            hint={`${metrics.servicePendingCount} case${metrics.servicePendingCount === 1 ? '' : 's'} · ${metrics.completedComplaints} completed`}
            icon={Wallet}
            tone={metrics.servicePendingAmount > 0 ? 'warning' : 'neutral'}
          />
        </StatGrid>

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <SearchInput
              wrapperClassName="flex-1 min-w-[220px] max-w-sm"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search complaints"
              placeholder="Search name, mobile, invoice or ID"
            />
            <SelectField
              wrapperClassName="w-full sm:w-56"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ComplaintStatus)}
              aria-label="Filter by complaint status"
            >
              <option value="ALL">All complaint statuses</option>
              {COMPLAINT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </SelectField>
            {role === 'admin' && (
              <SelectField wrapperClassName="w-full sm:w-52" value={showroomFilter} onChange={(e) => setShowroomFilter(e.target.value)} aria-label="Filter by showroom">
                <option value="ALL">All showrooms</option>
                {showrooms.map((sr) => (
                  <option key={sr.id} value={sr.code}>
                    {sr.code} · {sr.name}
                  </option>
                ))}
              </SelectField>
            )}
            <span className="ml-auto text-[12.5px] text-on-surface-variant tabular-nums">{filteredComplaints.length} complaints</span>
          </div>
          <p className="text-[12.5px] text-on-surface-variant">
            Warranty starts on the actual delivery date and is never extended when a complaint is accepted or completed.
          </p>

          {filteredComplaints.length === 0 ? (
            <div className="saas-card">
              <EmptyState icon={ShieldCheck} title="No complaints match your filters" description="Adjust the search or status filter to see more." />
            </div>
          ) : (
            <TableCard>
              <Table>
                <THead>
                  <Th>Complaint</Th>
                  <Th>Customer</Th>
                  <Th>Product</Th>
                  <Th>Warranty</Th>
                  <Th>Status</Th>
                  <Th align="right">Action</Th>
                </THead>
                <TBody>
                  {filteredComplaints.map((w) => {
                    const cov = computeWarrantyCoverage(w.deliveryDate, w.durationMonths);
                    const svc = computeServiceChargeSummary(w.serviceCharge);
                    const linkedInvoice = invoices.find((i) => i.invoiceNo === w.invoiceNo);
                    return (
                      <tr key={w.id}>
                        <Td nowrap>
                          <p className="font-mono text-[12.5px] font-semibold text-primary">{w.id}</p>
                          <p className="text-[12px] text-on-surface-variant tabular-nums">{w.complaintDate ? formatShortDate(w.complaintDate) : '—'}</p>
                        </Td>
                        <Td>
                          <p className="font-semibold text-on-surface">{w.customerName}</p>
                          <p className="font-mono text-[12px] text-on-surface-variant tabular-nums">{w.phone}</p>
                        </Td>
                        <Td className="max-w-[240px]">
                          <p className="font-medium text-on-surface leading-snug">{w.productName}</p>
                          <p className="text-[12px] text-on-surface-variant mt-0.5 flex items-center gap-1.5 flex-wrap">
                            {linkedInvoice ? (
                              <button type="button" onClick={() => openInvoiceDetail(linkedInvoice.id)} className="font-mono font-semibold text-primary hover:underline">
                                {w.invoiceNo}
                              </button>
                            ) : (
                              <span className="font-mono">{w.invoiceNo}</span>
                            )}
                            <span>· {formatWarrantyLabel(w.durationMonths)}</span>
                          </p>
                          {svc.hasCharge && (
                            <p className="text-[12px] font-medium text-warning mt-0.5">
                              Service {formatBDT(svc.totalCharge, 0)} · {svc.paymentStatus}
                            </p>
                          )}
                        </Td>
                        <Td nowrap>
                          <StatusBadge tone={cov.status === 'Active' ? 'success' : cov.status === 'Expired' ? 'error' : 'neutral'}>{cov.statusLabel}</StatusBadge>
                          <p className="font-mono text-[12px] text-on-surface-variant tabular-nums mt-1">{cov.expiryLabel}</p>
                          {cov.status === 'Active' && <p className="text-[11.5px] text-success">{cov.remainingLabel} left</p>}
                        </Td>
                        <Td nowrap>
                          <StatusBadge tone={complaintTone(w.status)}>{w.status}</StatusBadge>
                        </Td>
                        <Td align="right" nowrap>
                          <Button size="sm" variant="soft" onClick={() => openWarrantyClaim(w.id)}>
                            Manage
                          </Button>
                        </Td>
                      </tr>
                    );
                  })}
                </TBody>
              </Table>
            </TableCard>
          )}
        </div>
      </PageContainer>
    </AppShell>
  );
};
