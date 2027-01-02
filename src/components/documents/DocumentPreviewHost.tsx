import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { StoredDocumentKind } from '../../types';
import { isNativeApp } from '../../utils/native';
import { Download, FileText, Layers, MessageCircle, Printer, Receipt, Share2 } from 'lucide-react';
import { canAccessShowroomInvoice, useApp } from '../../context/AppContext';
import { formatAuditTimestamp } from '../../data/seedData';
import { buildDocument, refKey } from '../../utils/documents/builders';
import { saveDocumentSnapshot } from '../../utils/documents/storage';
import {
  PdfBundle,
  ShareOutcome,
  createPdfBundle,
  downloadBlob,
  shareFileNative,
  shareViaWhatsApp,
  supportsNativeFileShare,
} from '../../utils/documents/share';
import { PaperDocument } from '../../utils/documents/model';
import { Button, EmptyState, Modal, Notice } from '../ui';
import { DocumentPaper, PAPER_WIDTH_PX } from './DocumentPaper';
import { closeDocumentPreview, useDocumentPreviewRequest, withPlannedAdvance } from './documentStore';

/** Shows the fixed-size paper scaled down to fit the available width (mounted together with the paper). */
const PaperViewport: React.FC<{ doc: PaperDocument }> = ({ doc }) => {
  const paperWidth = PAPER_WIDTH_PX[doc.paper];
  const fitRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [paperHeight, setPaperHeight] = useState(0);

  useEffect(() => {
    const fit = fitRef.current;
    const paper = paperRef.current;
    if (!fit || !paper || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      // padding of the viewport is 12px (mobile) / 20px (sm+) on each side
      const style = getComputedStyle(fit);
      const inner = fit.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      setScale(Math.min(1, Math.max(0.25, inner / paperWidth)));
      setPaperHeight(paper.offsetHeight);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(fit);
    ro.observe(paper);
    return () => ro.disconnect();
  }, [paperWidth]);

  return (
    <div ref={fitRef} className="rounded-xl bg-surface-container p-3 sm:p-5 overflow-hidden border border-outline-variant">
      <div style={{ width: paperWidth * scale, height: paperHeight * scale, margin: '0 auto' }}>
        <div
          ref={paperRef}
          className="shadow-[var(--shadow-md)]"
          style={{ width: paperWidth, transform: `scale(${scale})`, transformOrigin: 'top left' }}
        >
          <DocumentPaper doc={doc} />
        </div>
      </div>
    </div>
  );
};

export const DocumentPreviewHost: React.FC = () => {
  const request = useDocumentPreviewRequest();
  const {
    invoices,
    showrooms,
    settings,
    serviceCharges,
    role,
    activeShowroom,
    authUser,
    activeStaff,
    addActivity,
    setPrintModal,
    storedDocuments,
    phase2Ready,
    rememberStoredDocument,
  } = useApp();

  const [bundle, setBundle] = useState<PdfBundle | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ShareOutcome | null>(null);
  const [printTick, setPrintTick] = useState(0);
  const autoPrinted = useRef(false);

  const ref = request?.ref;
  const adhoc = request?.adhoc;
  const isServiceReceipt = ref?.kind === 'service_receipt';
  const invoice = ref && !isServiceReceipt ? invoices.find((i) => i.id === ref.invoiceId) : undefined;
  const charge = ref && isServiceReceipt ? serviceCharges.find((c) => c.id === ref.serviceChargeId) : undefined;
  const allowed = adhoc
    ? role === 'admin'
    : charge
    ? role === 'admin' || charge.showroomCode === activeShowroom.code
    : !!invoice && canAccessShowroomInvoice(role, activeShowroom.code, invoice.showroomCode);
  const customerName = invoice?.customerName ?? charge?.customerName;
  const customerPhone = invoice?.customerPhone ?? charge?.customerPhone;
  const docShowroom = adhoc?.showroomCode ?? invoice?.showroomCode ?? charge?.showroomCode ?? '';

  const doc = useMemo(() => {
    if (!request || !allowed) return null;
    if (request.adhoc) return request.adhoc.doc;
    if (!request.ref) return null;
    return buildDocument(request.ref, {
      invoices: invoices.map((i) => (i.id === request.ref!.invoiceId ? withPlannedAdvance(i) : i)),
      showrooms,
      settings,
      serviceCharges,
    });
  }, [request, allowed, invoices, showrooms, settings, serviceCharges]);

  useEffect(() => {
    setBundle(null);
    setBuildError(null);
    setOutcome(null);
    autoPrinted.current = false;
    if (!doc) return;
    let cancelled = false;
    createPdfBundle(doc)
      .then((b) => !cancelled && setBundle(b))
      .catch(() => !cancelled && setBuildError('The PDF could not be generated. Printing the preview still works.'));
    return () => {
      cancelled = true;
    };
    // Rebuild only when the underlying document identity changes.
  }, [doc?.number, doc?.kind, doc?.generatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- Printing: print the same HTML the user is previewing ---------- */
  useEffect(() => {
    if (printTick === 0) return;
    if (isNativeApp()) {
      // No print dialog in an app shell: hand over the PDF instead.
      if (bundle) void shareFileNative(doc!, bundle).catch(() => undefined);
      return;
    }
    document.body.classList.add('printing-document');
    const cleanup = () => document.body.classList.remove('printing-document');
    window.addEventListener('afterprint', cleanup, { once: true });
    const t = window.setTimeout(() => window.print(), 80);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('afterprint', cleanup);
      cleanup();
    };
  }, [printTick]);

  useEffect(() => {
    if (doc && request?.autoPrint && !autoPrinted.current) {
      autoPrinted.current = true;
      setPrintTick((n) => n + 1);
    }
  }, [doc, request?.autoPrint]);

  const handleClose = useCallback(() => {
    setPrintTick(0);
    closeDocumentPreview();
  }, []);

  const record = (message: string) => {
    if (!docShowroom || adhoc) return;
    addActivity({
      actor: authUser?.name || activeStaff.name,
      showroomCode: docShowroom,
      type: 'invoice',
      message,
      invoiceNo: invoice?.invoiceNo ?? charge?.invoiceNo,
      timestamp: formatAuditTimestamp(),
    });
  };

  /** Keeps a private copy of every PDF that leaves the app (download / share / print). Never blocks the action. */
  const persistSnapshot = async (activeBundle: PdfBundle | null) => {
    if (!doc || !activeBundle || !phase2Ready || !docShowroom) return;
    const docKey = adhoc ? adhoc.docKey : ref ? refKey(ref) : '';
    if (!docKey) return;
    try {
      const saved = await saveDocumentSnapshot({
        doc,
        bundle: activeBundle,
        docKey,
        kind: adhoc ? adhoc.kind : (ref!.kind as StoredDocumentKind),
        showroomCode: docShowroom,
        invoiceId: invoice?.id,
        invoiceNo: invoice?.invoiceNo ?? charge?.invoiceNo,
        customerName,
        existing: storedDocuments.find((d) => d.docKey === docKey),
      });
      if (saved) rememberStoredDocument(saved);
    } catch (err) {
      console.warn('Could not keep a stored copy of this PDF:', err);
    }
  };

  const handleDownload = () => {
    if (!bundle || !doc) return;
    downloadBlob(bundle.blob, doc.fileName);
    setOutcome({ status: 'downloaded', message: `Downloaded ${doc.fileName}.` });
    void persistSnapshot(bundle);
  };

  const handleNativeShare = async () => {
    if (!bundle || !doc) return;
    const result = await shareFileNative(doc, bundle, customerName);
    setOutcome(result);
    if (result.status !== 'cancelled') void persistSnapshot(bundle);
    if (result.channel === 'share-sheet') record(`${doc.title} ${doc.number} shared through the device share sheet`);
  };

  const handleWhatsApp = async () => {
    if (!bundle || !doc) return;
    const result = await shareViaWhatsApp(doc, bundle, { name: customerName, phone: customerPhone });
    setOutcome(result);
    if (result.status !== 'cancelled') void persistSnapshot(bundle);
    if (result.channel === 'share-sheet') record(`${doc.title} ${doc.number} shared through the device share sheet (WhatsApp offered)`);
    if (result.channel === 'whatsapp-link') record(`WhatsApp opened for ${doc.title} ${doc.number} (PDF attached manually by staff, not sent automatically)`);
  };

  if (!request) return null;

  const nativeShare = supportsNativeFileShare();
  const toneFor = (s?: ShareOutcome['status']) => (s === 'error' ? 'error' : s === 'cancelled' || s === 'downloaded' ? 'warning' : 'success');

  const footer = doc ? (
    <>
      {ref?.kind === 'invoice' && (
        <Button
          variant="ghost"
          icon={Layers}
          onClick={() => {
            handleClose();
            setPrintModal({ type: 'a4-complete', invoiceId: ref!.invoiceId });
          }}
        >
          Full order package
        </Button>
      )}
      {ref?.kind === 'receipt' && (
        <Button
          variant="ghost"
          icon={Receipt}
          onClick={() => {
            handleClose();
            setPrintModal({ type: 'thermal-80mm', invoiceId: ref!.invoiceId, receiptId: ref!.paymentId });
          }}
        >
          80mm thermal
        </Button>
      )}
      <Button
        icon={Printer}
        onClick={() => {
          setPrintTick((n) => n + 1);
          void persistSnapshot(bundle);
        }}
      >
        Print
      </Button>
      {nativeShare && (
        <Button icon={Share2} onClick={handleNativeShare} disabled={!bundle}>
          Share
        </Button>
      )}
      <Button icon={MessageCircle} onClick={handleWhatsApp} disabled={!bundle}>
        WhatsApp
      </Button>
      <Button variant="primary" icon={Download} onClick={handleDownload} disabled={!bundle}>
        Download PDF
      </Button>
    </>
  ) : undefined;

  return (
    <>
      <Modal
        size="xl"
        icon={FileText}
        title={doc ? `${doc.title} · ${doc.number}` : 'Document'}
        description={doc ? `${doc.paper.toUpperCase()} · ${customerName ?? ''}` : undefined}
        onClose={handleClose}
        footer={footer}
        escape
      >
        {!doc ? (
          <EmptyState
            icon={FileText}
            title={allowed ? 'This document is not available' : 'You do not have access to this document'}
            description={
              allowed
                ? 'It can no longer be produced from the current records (for example, the invoice status or delivery details changed).'
                : 'Staff can only open documents for their own showroom.'
            }
          />
        ) : (
          <div className="flex flex-col gap-4">
            {outcome && <Notice tone={toneFor(outcome.status)}>{outcome.message}</Notice>}
            {buildError && <Notice tone="error">{buildError}</Notice>}
            {!bundle && !buildError && (
              <p className="flex items-center gap-2 text-[12.5px] text-on-surface-variant">
                <span className="cf-bone inline-block h-3 w-16" aria-hidden="true" /> Preparing PDF…
              </p>
            )}
            <PaperViewport doc={doc} />
          </div>
        )}
      </Modal>
      {doc && printTick > 0 &&
        createPortal(
          <div className="document-print-root">
            <DocumentPaper doc={doc} />
          </div>,
          document.body
        )}
    </>
  );
};
