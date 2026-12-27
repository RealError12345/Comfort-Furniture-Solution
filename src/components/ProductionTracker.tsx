import React, { useState } from 'react';
import { Clock, Factory, History, ShieldCheck, Truck } from 'lucide-react';
import { DeliveryStatus, ProductionStatus, ProductionStatusLog } from '../types';
import {
  PRODUCTION_STAGES,
  getDeliveryVisualMeta,
  getProductionVisualMeta,
} from '../utils/productionStatus';
import { Button, Modal } from './ui';

export const ProductionStatusPill: React.FC<{
  status?: ProductionStatus | null;
  onClick?: () => void;
}> = ({ status, onClick }) => {
  const meta = getProductionVisualMeta(status);
  const content = (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap ${meta.badgeClass}`}
    >
      <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`} />
      {meta.label}
    </span>
  );

  if (!onClick) return content;
  return (
    <button
      type="button"
      onClick={onClick}
      className="hover:opacity-85 transition-opacity focus:outline-none"
      title="View production status history"
    >
      {content}
    </button>
  );
};

export const DeliveryStatusPill: React.FC<{
  status?: DeliveryStatus | null;
}> = ({ status }) => {
  const meta = getDeliveryVisualMeta(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap ${meta.badgeClass}`}
    >
      <Truck className="w-3 h-3 shrink-0" />
      {meta.label}
    </span>
  );
};

interface ProductionProgressTrackProps {
  invoiceNo: string;
  status?: ProductionStatus | null;
  updatedAt?: string;
  updatedBy?: string;
  note?: string;
  logs?: ProductionStatusLog[];
  compact?: boolean;
}

export const ProductionProgressTrack: React.FC<ProductionProgressTrackProps> = ({
  invoiceNo,
  status,
  updatedAt,
  updatedBy,
  note,
  logs = [],
  compact = false,
}) => {
  const [historyOpen, setHistoryOpen] = useState(false);
  const meta = getProductionVisualMeta(status);

  return (
    <>
      <button
        type="button"
        onClick={() => setHistoryOpen(true)}
        className={`w-full text-left rounded-xl border border-outline-variant bg-surface-container-low/70 hover:bg-surface-container-low hover:border-primary-border transition-colors ${
          compact ? 'px-2.5 py-2' : 'p-3'
        }`}
        title="Click to inspect full production history and manager notes"
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-on-surface">
            <Factory className="w-3.5 h-3.5 text-primary" />
            Production
          </span>
          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${meta.badgeClass}`}>
            {meta.label}
          </span>
        </div>

        {/* 3-Stage Horizontal Progress Indicator: Red -> Yellow -> Green */}
        <div className="grid grid-cols-3 gap-1.5 items-center">
          {PRODUCTION_STAGES.map((stage, idx) => {
            const stageMeta = getProductionVisualMeta(stage);
            const active = idx <= meta.stageIndex;
            const current = idx === meta.stageIndex;
            return (
              <div key={stage} className="flex flex-col gap-1">
                <div
                  className={`h-2 rounded-full transition-all ${
                    active ? stageMeta.barClass : 'bg-outline-variant/60'
                  } ${current ? 'ring-2 ring-offset-1 ring-primary/30' : ''}`}
                />
                {!compact && (
                  <span
                    className={`text-[10.5px] truncate ${
                      current ? 'font-semibold text-on-surface' : 'text-on-surface-variant'
                    }`}
                  >
                    {stage}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {!compact && (updatedBy || note) && (
          <p className="text-[11.5px] text-on-surface-variant mt-2 truncate">
            {updatedBy ? `${updatedBy}` : 'Update'}
            {updatedAt ? ` · ${updatedAt}` : ''}
            {note ? ` — "${note}"` : ''}
          </p>
        )}
      </button>

      {historyOpen && (
        <Modal
          size="md"
          icon={History}
          title={`Production Timeline · ${invoiceNo}`}
          description={`Current stage: ${meta.label} (${logs.length} logged update${logs.length === 1 ? '' : 's'})`}
          onClose={() => setHistoryOpen(false)}
          footer={<Button onClick={() => setHistoryOpen(false)}>Close</Button>}
        >
          <div className="flex flex-col gap-4">
            <div className="rounded-xl border border-outline-variant bg-surface-container-low p-3.5">
              <div className="grid grid-cols-3 gap-2">
                {PRODUCTION_STAGES.map((stage, idx) => {
                  const sMeta = getProductionVisualMeta(stage);
                  const reached = idx <= meta.stageIndex;
                  return (
                    <div key={stage} className="flex flex-col gap-1.5">
                      <div className={`h-2.5 rounded-full ${reached ? sMeta.barClass : 'bg-outline-variant'}`} />
                      <span className="text-[11.5px] font-semibold text-on-surface">{stage}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {logs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-outline p-5 text-center text-[13px] text-on-surface-variant">
                No status updates logged yet. Production is currently <strong>{meta.label}</strong>.
              </div>
            ) : (
              <ol className="flex flex-col gap-2.5 max-h-[360px] overflow-y-auto pr-1">
                {logs.map((log) => {
                  const nextMeta = getProductionVisualMeta(log.newStatus);
                  return (
                    <li
                      key={log.id}
                      className="rounded-xl border border-outline-variant bg-surface p-3 flex flex-col gap-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${nextMeta.badgeClass}`}>
                            {log.previousStatus ? `${log.previousStatus} → ${log.newStatus}` : log.newStatus}
                          </span>
                          {log.isAdminCorrection && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary-container text-primary text-[10.5px] font-semibold">
                              <ShieldCheck className="w-3 h-3" />
                              Admin Override
                            </span>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11.5px] text-on-surface-variant font-mono">
                          <Clock className="w-3 h-3" />
                          {log.createdAt}
                        </span>
                      </div>
                      <p className="text-[12.5px] text-on-surface font-medium">
                        Updated by {log.actorName}{' '}
                        <span className="text-on-surface-variant font-normal">
                          ({log.actorRole === 'admin' ? 'Central Admin' : 'Factory Manager'})
                        </span>
                      </p>
                      {log.note && (
                        <p className="text-[12.5px] text-tertiary bg-surface-container-low rounded-lg px-2.5 py-1.5">
                          {log.note}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </Modal>
      )}
    </>
  );
};
