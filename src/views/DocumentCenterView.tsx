import React, { useEffect, useMemo, useState } from 'react';
import { Download, Eye, FileText, FolderOpen, Printer, Share2, Trash2, Truck, Receipt, ShieldCheck, FilePen, Wrench } from 'lucide-react';
import { DeleteDocumentDialog } from '../components/documents/DeleteDocumentDialog';
import { DeletedDocumentsPanel } from '../components/documents/DeletedDocumentsPanel';
import { AppShell } from '../components/AppShell';
import { openDocumentPreview } from '../components/documents/documentStore';
import {
  Button,
  EmptyState,
  HeaderBar,
  IconButton,
  PageContainer,
  Pagination,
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
  Toolbar,
  Tone,
  inputCls,
} from '../components/ui';
import { canAccessShowroomInvoice, useApp } from '../context/AppContext';
import { formatShortDate } from '../data/seedData';
import { DocumentRecord, listDocumentRecords, listServiceReceiptRecords } from '../utils/documents/builders';
import { downloadDocumentPdf } from '../utils/documents/actions';
import { DOCUMENT_KIND_LABEL, DocumentKind } from '../utils/documents/model';

const PAGE_SIZE = 12;

const KIND_TONE: Record<DocumentKind, Tone> = {
  invoice: 'info',
  quotation: 'gold',
  receipt: 'success',
  challan: 'warning',
  warranty: 'neutral',
  service_receipt: 'gold',
};

const day = (d: string) => (d || '').slice(0, 10);

export const DocumentCenterView: React.FC = () => {
  const { invoices, customers, showrooms, settings, serviceCharges, deletedDocumentKeys, role, activeShowroom, openInvoiceDetail, openCustomerProfile, showToast } = useApp();

  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'ALL' | DocumentKind>('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [page, setPage] = useState(1);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const scopedInvoices = useMemo(
    () => invoices.filter((i) => canAccessShowroomInvoice(role, activeShowroom.code, i.showroomCode)),
    [invoices, role, activeShowroom.code]
  );
  const scopedCharges = useMemo(
    () => serviceCharges.filter((c) => role === 'admin' || c.showroomCode === activeShowroom.code),
    [serviceCharges, role, activeShowroom.code]
  );
  const [tab, setTab] = useState<'documents' | 'deleted'>('documents');
  const [toDelete, setToDelete] = useState<DocumentRecord | null>(null);
  const records = useMemo(() => {
    const hidden = new Set(deletedDocumentKeys);
    return [...listDocumentRecords(scopedInvoices), ...listServiceReceiptRecords(scopedCharges, scopedInvoices)].filter((r) => !hidden.has(r.key));
  }, [scopedInvoices, scopedCharges, deletedDocumentKeys]);

  const currentName = useMemo(() => new Map(customers.map((c) => [c.id, c.name.toLowerCase()])), [customers]);

  const counts = useMemo(() => {
    const c: Record<DocumentKind, number> = { invoice: 0, quotation: 0, receipt: 0, challan: 0, warranty: 0, service_receipt: 0 };
    records.forEach((r) => (c[r.kind] += 1));
    return c;
  }, [records]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = records.filter((r) => {
      if (kind !== 'ALL' && r.kind !== kind) return false;
      if (from && day(r.date) < from) return false;
      if (to && day(r.date) > to) return false;
      if (!q) return true;
      return (
        r.number.toLowerCase().includes(q) ||
        r.invoiceNo.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        (currentName.get(r.customerId) || '').includes(q) ||
        r.customerPhone.replace(/\D/g, '').includes(q.replace(/\D/g, '') || '\u0000')
      );
    });
    list.sort((a, b) => (sort === 'newest' ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)));
    return list;
  }, [records, query, kind, from, to, sort, currentName]);

  useEffect(() => setPage(1), [query, kind, from, to, sort]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const rows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const hasFilters = query || kind !== 'ALL' || from || to;

  const quickDownload = async (rec: DocumentRecord) => {
    setBusyKey(rec.key);
    const result = await downloadDocumentPdf(rec.ref, { invoices: scopedInvoices, showrooms, settings, serviceCharges: scopedCharges });
    setBusyKey(null);
    if (result === 'unavailable') showToast('This document can no longer be produced from the current records.');
    else if (result === 'error') showToast('The PDF could not be generated. Please try again.');
  };

  const clearFilters = () => {
    setQuery('');
    setKind('ALL');
    setFrom('');
    setTo('');
  };

  return (
    <AppShell
      headerContent={
        <HeaderBar
          title="Document center"
          subtitle={
            role === 'admin'
              ? 'Invoices, quotations, receipts, service receipts, challans and warranty certificates'
              : `${activeShowroom.name} (${activeShowroom.code}) documents`
          }
        />
      }
    >
      <PageContainer>
        <StatGrid cols={3}>
          <StatCard label="Invoices" value={counts.invoice} icon={FileText} tone="info" hint="Finalized sales" />
          <StatCard label="Quotations" value={counts.quotation} icon={FilePen} tone="gold" hint="From draft orders" />
          <StatCard label="Receipts" value={counts.receipt} icon={Receipt} tone="success" hint="One per payment" />
          <StatCard label="Challans" value={counts.challan} icon={Truck} tone="warning" hint="Delivery notes" />
          <StatCard label="Warranty certificates" value={counts.warranty} icon={ShieldCheck} tone="neutral" hint="Delivered, covered items" />
          <StatCard label="Service receipts" value={counts.service_receipt} icon={Wrench} tone="gold" hint="Service charge payments" />
        </StatGrid>

        {role === 'admin' && (
          <div className="flex gap-2">
            <Button size="sm" variant={tab === 'documents' ? 'primary' : 'soft'} onClick={() => setTab('documents')}>Documents</Button>
            <Button size="sm" variant={tab === 'deleted' ? 'primary' : 'soft'} onClick={() => setTab('deleted')}>
              Deleted documents
            </Button>
          </div>
        )}
        {tab === 'deleted' && role === 'admin' ? <DeletedDocumentsPanel /> : <>

        <div className="flex flex-col gap-3">
          <Toolbar>
            <SearchInput
              wrapperClassName="w-full sm:w-72"
              placeholder="Search document, invoice, customer or phone…"
              aria-label="Search documents"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <SelectField wrapperClassName="w-full sm:w-52" aria-label="Filter by document type" value={kind} onChange={(e) => setKind(e.target.value as 'ALL' | DocumentKind)}>
              <option value="ALL">All document types</option>
              {(Object.keys(DOCUMENT_KIND_LABEL) as DocumentKind[]).map((k) => (
                <option key={k} value={k}>
                  {DOCUMENT_KIND_LABEL[k]}
                </option>
              ))}
            </SelectField>
            <label className="flex items-center gap-2 text-[12.5px] text-on-surface-variant">
              From
              <input type="date" aria-label="From date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={`${inputCls} w-[10.5rem]`} />
            </label>
            <label className="flex items-center gap-2 text-[12.5px] text-on-surface-variant">
              To
              <input type="date" aria-label="To date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={`${inputCls} w-[10.5rem]`} />
            </label>
            <SelectField wrapperClassName="w-full sm:w-40" aria-label="Sort order" value={sort} onChange={(e) => setSort(e.target.value as 'newest' | 'oldest')}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </SelectField>
            {hasFilters && (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </Toolbar>
        </div>

        <TableCard footer={<Pagination page={safePage} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} noun="documents" />}>
          {rows.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title={records.length === 0 ? 'No documents yet' : 'No documents match your filters'}
              description={
                records.length === 0
                  ? 'Documents appear here automatically as invoices, payments and deliveries are recorded.'
                  : 'Try a different search term, document type or date range.'
              }
              action={hasFilters ? <Button onClick={clearFilters}>Clear filters</Button> : undefined}
            />
          ) : (
            <Table>
              <THead>
                <Th>Document</Th>
                <Th>Type</Th>
                <Th>Customer</Th>
                <Th>Invoice</Th>
                <Th>Date · created by</Th>
                <Th align="right">Actions</Th>
              </THead>
              <TBody>
                {rows.map((r) => (
                  <tr key={r.key}>
                    <Td nowrap>
                      <p className="font-mono text-[12.5px] font-semibold text-primary">{r.number}</p>
                    </Td>
                    <Td nowrap>
                      <div className="flex items-center gap-1.5">
                        <StatusBadge tone={KIND_TONE[r.kind]}>{DOCUMENT_KIND_LABEL[r.kind]}</StatusBadge>
                        {r.voided && <StatusBadge tone="error">Void</StatusBadge>}
                      </div>
                    </Td>
                    <Td className="max-w-[220px]">
                      <button type="button" onClick={() => openCustomerProfile(r.customerId)} className="font-semibold text-on-surface truncate max-w-full hover:text-primary hover:underline text-left">
                        {r.customerName}
                      </button>
                      <p className="text-[12px] text-on-surface-variant truncate tabular-nums">{r.customerPhone}</p>
                    </Td>
                    <Td nowrap>
                      <button type="button" onClick={() => openInvoiceDetail(r.invoiceId)} className="font-mono text-[12.5px] font-semibold text-primary hover:underline">
                        {r.invoiceNo}
                      </button>
                    </Td>
                    <Td nowrap>
                      <p className="tabular-nums">{formatShortDate(day(r.date))}</p>
                      <p className="text-[12px] text-on-surface-variant">{r.createdBy}</p>
                    </Td>
                    <Td align="right" nowrap>
                      <div className="inline-flex items-center gap-0.5">
                        <IconButton icon={Eye} label={`Preview ${r.number}`} onClick={() => openDocumentPreview(r.ref)} />
                        <IconButton icon={Download} label={`Download ${r.number} as PDF`} disabled={busyKey === r.key} onClick={() => quickDownload(r)} />
                        <IconButton icon={Printer} label={`Print ${r.number}`} onClick={() => openDocumentPreview(r.ref, { autoPrint: true })} />
                        <IconButton icon={Share2} label={`Share ${r.number}`} onClick={() => openDocumentPreview(r.ref)} />
                        <IconButton icon={Trash2} label={`Delete ${r.number}`} onClick={() => setToDelete(r)} />
                      </div>
                    </Td>
                  </tr>
                ))}
              </TBody>
            </Table>
          )}
        </TableCard>
        </>}
        {toDelete && <DeleteDocumentDialog record={toDelete} onClose={() => setToDelete(null)} />}
      </PageContainer>
    </AppShell>
  );
};
