import { parseSpecLine } from '../../utils/specLine';
import React from 'react';
import { LOGO_BED, LOGO_WATERMARK } from '../logoData';
import { DocTone, PaperDocument, cellOf } from '../../utils/documents/model';

/* The sheet is physical paper, so it uses fixed light colours (identical to the PDF)
   and never follows the dark theme. */
const C = {
  bronze: '#8A5A2B',
  ink: '#1D1912',
  muted: '#6A6152',
  line: '#E8E1D1',
  head: '#F3EDE0',
  tone: { neutral: '#1D1912', success: '#2E7D4F', warning: '#B45309', error: '#D13438' } as Record<DocTone, string>,
  toneBg: { neutral: '#F3EDE0', success: '#E9F5EE', warning: '#FFF7E0', error: '#FDF0EF' } as Record<DocTone, string>,
};

export const PAPER_WIDTH_PX = { a4: 793.7, a5: 559.4 } as const;

const Logo: React.FC<{ size: number }> = ({ size }) => (
  <span
    aria-hidden="true"
    style={{ width: size, height: size, borderRadius: size * 0.16, background: '#F5ECD9', border: '1.2pt solid #3B2A4F', boxSizing: 'border-box', display: 'inline-flex', flexShrink: 0 }}
  >
    <img src={LOGO_BED} alt="" style={{ width: '74%', height: 'auto', margin: 'auto' }} />
  </span>
);

const SectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p style={{ color: C.bronze, fontWeight: 700, fontSize: '8pt', letterSpacing: '0.04em', textTransform: 'uppercase', margin: '14pt 0 6pt' }}>
    {children}
  </p>
);

export const DocumentPaper: React.FC<{ doc: PaperDocument }> = ({ doc }) => {
  const a5 = doc.paper === 'a5';
  const base = a5 ? 8.5 : 9;
  const M = a5 ? 30 : 40;

  return (
    <article
      className={`doc-paper doc-paper--${doc.paper}`}
      aria-label={`${doc.title} ${doc.number}`}
      style={{
        width: `${PAPER_WIDTH_PX[doc.paper]}px`,
        minHeight: a5 ? '793px' : '1122px',
        padding: `${M}pt`,
        background: '#FFFFFF',
        color: C.ink,
        fontFamily: 'Helvetica, Arial, "Noto Sans Bengali", "Nirmala UI", sans-serif',
        fontSize: `${base}pt`,
        lineHeight: 1.35,
        boxSizing: 'border-box',
        position: 'relative',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <img
        src={LOGO_WATERMARK}
        alt=""
        aria-hidden="true"
        style={{ position: 'absolute', left: '14%', top: '50%', width: '72%', transform: 'translateY(-50%)', pointerEvents: 'none', printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
      />
      {/* Anti-fraud Practice / Training Stamp */}
      {doc.watermark && (
        <>
          <div
            style={{
              marginBottom: '10pt',
              padding: '5pt 10pt',
              borderRadius: '4pt',
              border: `1pt solid ${C.tone.error}`,
              background: C.toneBg.error,
              color: C.tone.error,
              textAlign: 'center',
              fontSize: '8pt',
              fontWeight: 700,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
            }}
          >
            {doc.watermark}
          </div>
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 10,
            }}
          >
            <div
              style={{
                transform: 'rotate(-28deg)',
                border: '3pt solid rgba(209, 52, 56, 0.22)',
                borderRadius: '8pt',
                padding: '10pt 22pt',
                textAlign: 'center',
                color: 'rgba(209, 52, 56, 0.20)',
                fontWeight: 800,
              }}
            >
              <div style={{ fontSize: '30pt', letterSpacing: '0.08em', lineHeight: 1.05 }}>PRACTICE COPY</div>
              <div style={{ fontSize: '10pt', letterSpacing: '0.12em', marginTop: '3pt' }}>
                NOT VALID FOR OFFICIAL USE
              </div>
            </div>
          </div>
        </>
      )}

      {/* Header */}
      <header style={{ display: 'flex', justifyContent: 'space-between', gap: '16pt', paddingBottom: '8pt', borderBottom: `1.2pt solid ${C.bronze}` }}>
        <div style={{ display: 'flex', gap: '10pt', minWidth: 0, flex: 1 }}>
          <Logo size={a5 ? 40 : 48} />
          <div style={{ minWidth: 0 }}>
            <p style={{ margin: 0, fontWeight: 700, fontFamily: '"Times New Roman", Times, serif', fontSize: a5 ? '11pt' : '14pt', color: C.ink, lineHeight: 1.2 }}>{doc.brand.name}</p>
            {doc.brand.tagline && <p style={{ margin: '2pt 0 0', fontSize: '8pt', color: C.bronze }}>{doc.brand.tagline}</p>}
            {doc.brand.lines.map((l, i) => (
              <p key={i} style={{ margin: 0, fontSize: '8pt', color: C.muted }}>
                {l}
              </p>
            ))}
          </div>
        </div>
        <div style={{ textAlign: 'right', width: a5 ? '150pt' : '190pt', flexShrink: 0 }}>
          <p style={{ margin: 0, fontWeight: 700, fontFamily: '"Times New Roman", Times, serif', fontSize: a5 ? '13pt' : '16pt', color: C.bronze, textTransform: 'uppercase', lineHeight: 1.15 }}>
            {doc.title}
          </p>
          {doc.badge && (
            <span
              style={{
                display: 'inline-block',
                marginTop: '5pt',
                padding: '1pt 7pt',
                borderRadius: '999px',
                border: `0.6pt solid ${C.tone[doc.badge.tone]}`,
                background: C.toneBg[doc.badge.tone],
                color: C.tone[doc.badge.tone],
                fontWeight: 700,
                fontSize: '8pt',
              }}
            >
              {doc.badge.text}
            </span>
          )}
          <dl style={{ margin: '6pt 0 0', display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: '10pt', rowGap: '2pt', fontSize: '8pt' }}>
            {doc.meta.map((m) => (
              <React.Fragment key={m.label}>
                <dt style={{ color: C.muted, textAlign: 'left' }}>{m.label}</dt>
                <dd style={{ margin: 0, fontWeight: 700, color: C.ink, fontSize: '8.5pt' }}>{m.value}</dd>
              </React.Fragment>
            ))}
          </dl>
        </div>
      </header>

      {/* Parties */}
      {doc.parties.length > 0 && (
        <section style={{ display: 'grid', gridTemplateColumns: `repeat(${doc.parties.length}, 1fr)`, gap: '18pt', marginTop: '14pt' }}>
          {doc.parties.map((p) => (
            <div key={p.title}>
              <p style={{ margin: 0, color: C.bronze, fontWeight: 700, fontSize: '7.5pt', letterSpacing: '0.04em', textTransform: 'uppercase' }}>{p.title}</p>
              {p.lines.map((l, i) => (
                <p key={i} style={{ margin: '1pt 0 0', fontWeight: i === 0 ? 700 : 400, fontSize: `${base + 0.5}pt`, overflowWrap: 'anywhere' }}>
                  {l}
                </p>
              ))}
            </div>
          ))}
        </section>
      )}

      {/* Sections */}
      <div style={{ flex: 1 }}>
        {doc.sections.map((s, idx) => {
          if (s.type === 'table') {
            const total = s.columns.reduce((t, c) => t + c.weight, 0);
            return (
              <div key={idx}>
                {s.title && <SectionTitle>{s.title}</SectionTitle>}
                <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                  <colgroup>
                    {s.columns.map((c, i) => (
                      <col key={i} style={{ width: `${(c.weight / total) * 100}%` }} />
                    ))}
                  </colgroup>
                  <thead style={{ display: 'table-header-group' }}>
                    <tr style={{ background: C.head }}>
                      {s.columns.map((c, i) => (
                        <th key={i} scope="col" style={{ textAlign: c.align ?? 'left', padding: '5pt 6pt', fontSize: '8pt', fontWeight: 700 }}>
                          {c.header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {s.rows.length === 0 && (
                      <tr>
                        <td colSpan={s.columns.length} style={{ padding: '8pt 6pt', color: C.muted, borderBottom: `0.6pt solid ${C.line}` }}>
                          {s.emptyText || 'No records.'}
                        </td>
                      </tr>
                    )}
                    {s.rows.map((row, r) => (
                      <tr key={r} style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                        {row.map((raw, i) => {
                          const cell = cellOf(raw);
                          return (
                            <td
                              key={i}
                              style={{
                                padding: '4.5pt 6pt',
                                verticalAlign: 'top',
                                textAlign: s.columns[i].align ?? 'left',
                                borderBottom: `0.6pt solid ${C.line}`,
                                overflowWrap: 'anywhere',
                              }}
                            >
                              <span style={{ fontWeight: cell.bold ? 700 : 400, color: C.tone[cell.tone ?? 'neutral'] }}>{cell.text}</span>
                              <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: '10pt' }}>
                              {cell.sub?.map((t, k) => {
                                const spec = parseSpecLine(t);
                                return (
                                  <span
                                    key={k}
                                    style={{
                                      display: 'block',
                                      flex: spec && !spec.key && spec.value.length < 110 ? '1 1 40%' : '1 1 100%',
                                      fontSize: `${base - 1}pt`,
                                      color: spec ? undefined : C.muted,
                                      marginTop: spec ? '4pt' : 0,
                                      padding: spec?.key ? '2pt 4pt' : 0,
                                      borderLeft: spec?.key ? `2.5pt solid ${C.bronze}` : undefined,
                                      background: spec?.key ? '#f5efe3' : undefined,
                                      WebkitPrintColorAdjust: 'exact',
                                    }}
                                  >
                                    {spec ? <><b style={{ display: 'block', color: C.bronze }}>{spec.label.toUpperCase()}</b>{spec.value}</> : t}
                                  </span>
                                );
                              })}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }
          if (s.type === 'totals') {
            return (
              <div key={idx} style={{ marginTop: '12pt', marginLeft: 'auto', width: a5 ? '200pt' : '230pt', breakInside: 'avoid' }}>
                {s.rows.map((r, i) => (
                  <div
                    key={i}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: r.strong ? '5pt 0 3pt' : '2.5pt 0',
                      borderTop: r.strong ? `0.9pt solid ${C.bronze}` : undefined,
                      marginTop: r.strong ? '3pt' : 0,
                      fontSize: r.strong ? `${base + 1.5}pt` : `${base}pt`,
                      fontWeight: r.strong ? 700 : 400,
                    }}
                  >
                    <span style={{ color: r.strong ? C.ink : C.muted }}>{r.label}</span>
                    <span style={{ fontWeight: r.strong || r.tone ? 700 : 400, color: r.strong ? C.bronze : C.tone[r.tone ?? 'neutral'], fontVariantNumeric: 'tabular-nums' }}>
                      {r.value}
                    </span>
                  </div>
                ))}
              </div>
            );
          }
          if (s.type === 'details') {
            return (
              <div key={idx} style={{ breakInside: 'avoid' }}>
                {s.title && <SectionTitle>{s.title}</SectionTitle>}
                <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6pt 16pt' }}>
                  {s.items.map((it) => (
                    <div key={it.label}>
                      <dt style={{ fontSize: '7.5pt', color: C.muted }}>{it.label}</dt>
                      <dd style={{ margin: 0, fontWeight: 700, fontSize: `${base + 0.5}pt`, overflowWrap: 'anywhere' }}>{it.value || '—'}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            );
          }
          if (s.type === 'pageBreak') {
            return (
              <div
                key={idx}
                style={{
                  marginTop: '20pt',
                  paddingTop: '12pt',
                  borderTop: `1.5pt solid ${C.bronze}`,
                  breakBefore: 'page',
                  pageBreakBefore: 'always',
                }}
              >
                <p style={{ margin: 0, fontWeight: 700, fontSize: `${base + 3}pt`, color: C.bronze, textTransform: 'uppercase' }}>
                  {s.title}
                </p>
                {s.subtitle && (
                  <p style={{ margin: '2pt 0 0', fontSize: `${base - 0.5}pt`, color: C.muted }}>{s.subtitle}</p>
                )}
              </div>
            );
          }
          if (s.type === 'media') {
            return (
              <div key={idx} style={{ breakInside: 'avoid', marginTop: '10pt' }}>
                {s.title && <SectionTitle>{s.title}</SectionTitle>}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr',
                    gap: '14pt',
                  }}
                >
                  {s.items.map((item, i) => (
                    <div
                      key={i}
                      style={{
                        border: `0.8pt solid ${C.line}`,
                        borderRadius: '4pt',
                        overflow: 'hidden',
                        background: '#FFFFFF',
                      }}
                    >
                      <div
                        style={{
                          padding: '5pt 10pt',
                          background: C.head,
                          borderBottom: `0.6pt solid ${C.line}`,
                          fontSize: '8.5pt',
                          fontWeight: 700,
                          color: C.bronze,
                          textTransform: 'uppercase',
                        }}
                      >
                        {item.label}
                      </div>
                      <div style={{ padding: '10pt', textAlign: 'center' }}>
                        <img
                          src={item.src}
                          alt={item.label}
                          style={{
                            maxHeight: s.items.length === 1 ? '380pt' : '240pt',
                            maxWidth: '100%',
                            objectFit: 'contain',
                            margin: '0 auto',
                          }}
                        />
                      </div>
                      {item.caption && (
                        <div
                          style={{
                            padding: '6pt 10pt',
                            borderTop: `0.6pt solid ${C.line}`,
                            background: '#FCFAF6',
                            fontSize: '8.5pt',
                            fontWeight: 600,
                            color: C.ink,
                          }}
                        >
                          {item.caption}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          }
          if (s.type === 'signatures') {
            return (
              <div
                key={idx}
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${s.items.length}, 1fr)`,
                  gap: '20pt',
                  marginTop: '18pt',
                  breakInside: 'avoid',
                }}
              >
                {s.items.map((sig, i) => (
                  <div key={i}>
                    <div style={{ height: '38pt', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: '3pt' }}>
                      {sig.imageSrc ? (
                        <img src={sig.imageSrc} alt={sig.label} style={{ maxHeight: '34pt', maxWidth: '100%', objectFit: 'contain' }} />
                      ) : sig.date ? (
                        <span style={{ fontSize: `${base}pt`, fontWeight: 600, color: C.ink }}>{sig.date}</span>
                      ) : null}
                    </div>
                    <div style={{ borderTop: `0.6pt solid ${C.muted}`, paddingTop: '3pt', textAlign: 'center', fontSize: '8pt', color: C.muted }}>
                      {sig.label}
                      {sig.name ? ` · ${sig.name}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            );
          }
          return (
            <div key={idx} style={{ breakInside: 'avoid' }}>
              {s.title && <SectionTitle>{s.title}</SectionTitle>}
              {s.lines.map((l, i) => (
                <p key={i} style={{ margin: '0 0 3pt', color: C.muted, fontSize: `${base - 0.5}pt` }}>
                  {l}
                </p>
              ))}
            </div>
          );
        })}
      </div>

      {/* Signatures + footer */}
      {doc.signatures && doc.signatures.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${doc.signatures.length}, 1fr)`, gap: '28pt', marginTop: '38pt', breakInside: 'avoid' }}>
          {doc.signatures.map((label) => (
            <div key={label} style={{ borderTop: `0.6pt solid ${C.muted}`, paddingTop: '3pt', textAlign: 'center', fontSize: '8pt', color: C.muted }}>
              {label}
            </div>
          ))}
        </div>
      )}
      <footer style={{ marginTop: '22pt', paddingTop: '5pt', borderTop: `0.6pt solid ${C.line}`, display: 'flex', justifyContent: 'space-between', gap: '8pt', fontSize: '7.5pt', color: C.muted }}>
        <span>
          {doc.brand.name} · {doc.number}
          <br />
          Generated {doc.generatedAt}
        </span>
      </footer>
    </article>
  );
};
