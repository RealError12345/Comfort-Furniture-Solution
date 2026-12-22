import React, { useState } from 'react';
import { ExternalLink, RotateCcw, ShieldAlert } from 'lucide-react';
import { Button, EmptyState, StatusBadge, Table, TableCard, TBody, Td, THead, Th } from '../ui';
import { useApp } from '../../context/AppContext';
import { getStoredDocumentUrl } from '../../services/phase2Data';

/** Admin-only archive of deleted documents: who deleted what, why, and the saved PDF copy. */
export const DeletedDocumentsPanel: React.FC = () => {
  const { storedDocuments, restoreStoredDocument, showToast } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const deleted = storedDocuments.filter((d) => d.deletedAt).sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));

  const open = async (path?: string) => {
    if (!path) return showToast('No PDF copy was saved for this document.');
    try {
      window.open(await getStoredDocumentUrl(path), '_blank', 'noopener');
    } catch {
      showToast('Could not open the saved PDF.');
    }
  };

  if (deleted.length === 0) {
    return <TableCard><EmptyState icon={ShieldAlert} title="No deleted documents" description="Anything staff delete will show here with the reason and a saved copy." /></TableCard>;
  }
  return (
    <TableCard>
      <Table>
        <THead>
          <Th>Document</Th>
          <Th>Customer / invoice</Th>
          <Th>Deleted by</Th>
          <Th>Reason</Th>
          <Th align="right">Actions</Th>
        </THead>
        <TBody>
          {deleted.map((d) => (
            <tr key={d.id}>
              <Td nowrap>
                <p className="font-mono text-[12.5px] font-semibold text-primary">{d.number}</p>
                <div className="flex gap-1.5 mt-0.5">
                  <StatusBadge tone="neutral" dot={false}>{d.title}</StatusBadge>
                  {d.isSensitive && <StatusBadge tone="error" dot={false}>Sensitive</StatusBadge>}
                </div>
              </Td>
              <Td>
                <p className="font-semibold text-on-surface">{d.customerName || '—'}</p>
                <p className="text-[12px] text-on-surface-variant">{d.invoiceNo || ''} · {d.showroomCode}</p>
              </Td>
              <Td nowrap>
                <p>{d.deletedByName || 'Unknown'}</p>
                <p className="text-[12px] text-on-surface-variant">{(d.deletedAt || '').slice(0, 16).replace('T', ' ')}</p>
              </Td>
              <Td className="max-w-[260px]">{d.deleteReason || '—'}</Td>
              <Td align="right" nowrap>
                <div className="inline-flex gap-1.5">
                  <Button size="sm" icon={ExternalLink} onClick={() => void open(d.storagePath)}>View PDF</Button>
                  <Button
                    size="sm"
                    variant="soft"
                    icon={RotateCcw}
                    disabled={busy === d.docKey}
                    onClick={async () => {
                      setBusy(d.docKey);
                      await restoreStoredDocument(d.docKey);
                      setBusy(null);
                    }}
                  >
                    Restore
                  </Button>
                </div>
              </Td>
            </tr>
          ))}
        </TBody>
      </Table>
    </TableCard>
  );
};
