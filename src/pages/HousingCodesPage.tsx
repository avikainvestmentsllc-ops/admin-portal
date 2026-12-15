import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  listJurisdictions, listLegalDocuments, type Jurisdiction, type LegalDocument,
} from '../api/client';
import { toUserMessage } from '../api/errorMessages';
import { usePageHeader } from '../components/AppShell';
import HousingCodeUploadSlideIn from './HousingCodeUploadSlideIn';
import { DOC_STATUS_LABEL, DOC_STATUS_PILL, LEVEL_LABEL, day, money } from '../utils/housingCodes';

/**
 * Housing codes: the federal, state and city landlord-tenant law that leases are checked against. Each uploaded
 * document is read by the AI agents into draft rules; an admin approves them and publishes the document.
 * A jurisdiction counts in lease checks once it has approved rules in a published document.
 */
export default function HousingCodesPage() {
  const [jurisdictions, setJurisdictions] = useState<Jurisdiction[]>([]);
  const [documents, setDocuments] = useState<LegalDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [filter, setFilter] = useState<'ALL' | 'REVIEW' | 'PUBLISHED'>('ALL');
  const navigate = useNavigate();

  const load = useCallback(async () => {
    setError(null);
    try {
      const [j, d] = await Promise.all([listJurisdictions(), listLegalDocuments()]);
      setJurisdictions(j.jurisdictions);
      setDocuments(d.documents);
    } catch (e) {
      setError(toUserMessage(e, 'Could not load the housing-code library'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // While a document is being read, refresh every few seconds.
  const reading = documents.some((d) => d.status === 'EXTRACTING');
  useEffect(() => {
    if (!reading) return;
    const t = window.setInterval(() => { void load(); }, 4000);
    return () => window.clearInterval(t);
  }, [reading, load]);

  usePageHeader({
    title: 'Housing Codes',
    subtitle: 'Federal, state and city landlord-tenant law that leases are checked against',
    cta: { label: '+ Upload code', onClick: () => setUploading(true) },
  });

  const byJurisdiction = useMemo(() => new Map(jurisdictions.map((j) => [j.id, j])), [jurisdictions]);
  const live = jurisdictions.filter((j) => (j.approvedRules ?? 0) > 0);
  const toReview = documents.filter((d) => d.status === 'REVIEW').length;
  const shown = documents.filter((d) => filter === 'ALL' ? d.status !== 'RETIRED' : d.status === filter);

  return (
    <div className="content">
      {error && <div className="error" role="alert">{error}</div>}

      <div className="tile-grid">
        <div className="tile"><div><div className="tile-value">{live.length}</div><div className="tile-label">Jurisdictions in use</div></div></div>
        <div className="tile"><div><div className="tile-value">{live.reduce((n, j) => n + (j.approvedRules ?? 0), 0)}</div><div className="tile-label">Approved rules</div></div></div>
        <div className="tile"><div><div className="tile-value">{toReview}</div><div className="tile-label">Documents to review</div></div></div>
        <div className="tile"><div><div className="tile-value">{money(documents.reduce((n, d) => n + (d.cost_usd || 0), 0))}</div><div className="tile-label">AI reading cost</div></div></div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-head">
          <div>
            <div className="card-title">Coverage</div>
            <div className="card-sub">A lease is checked against federal law plus its state and city when they are here.
              Missing ones are named on the landlord's check.</div>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table" data-testid="coverage-table">
            <thead><tr><th>Jurisdiction</th><th>Level</th><th>Documents</th><th>Approved rules</th><th>Draft rules</th><th>Rule version</th></tr></thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="table-loading">Loading…</td></tr>
              ) : jurisdictions.map((j) => (
                <tr key={j.id} data-testid="coverage-row">
                  <td className="cell-strong">{j.name}{j.aliases.length > 0 && <span className="muted"> · also {j.aliases.join(', ')}</span>}</td>
                  <td>{LEVEL_LABEL[j.level]}</td>
                  <td className="cell-mono">{j.published ?? 0} published / {j.documents ?? 0}</td>
                  <td className="cell-mono">{(j.approvedRules ?? 0) > 0
                    ? j.approvedRules
                    : <span className="pill off">Not in use</span>}</td>
                  <td className="cell-mono">{j.draftRules ?? 0}</td>
                  <td className="cell-mono">v{j.rulesetVersion}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="toolbar">
        <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Show">
          <option value="ALL">All documents</option>
          <option value="REVIEW">Needs review</option>
          <option value="PUBLISHED">Published</option>
        </select>
      </div>
      <div className="table-wrap">
        <table className="data-table" data-testid="codes-table">
          <thead><tr><th>Document</th><th>Jurisdiction</th><th>Status</th><th>Sections</th><th>AI cost</th><th>Uploaded</th><th /></tr></thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="table-loading">Loading…</td></tr>
            ) : shown.length === 0 ? (
              <tr><td colSpan={7} className="table-empty">No documents yet. Upload a federal, state or city housing code to start.</td></tr>
            ) : shown.map((d) => (
              <tr key={d.id} data-testid="code-row" style={{ cursor: 'pointer' }} onClick={() => navigate(`/housing-codes/${d.id}`)}>
                <td className="cell-strong"><Link to={`/housing-codes/${d.id}`} onClick={(e) => e.stopPropagation()}>{d.title}</Link>
                  {d.citation && <div className="muted">{d.citation}</div>}</td>
                <td>{byJurisdiction.get(d.jurisdiction_id)?.name ?? '—'}</td>
                <td><span className={`pill ${DOC_STATUS_PILL[d.status]}`}>{DOC_STATUS_LABEL[d.status]}</span>
                  {d.status_note && <div className="muted">{d.status_note}</div>}</td>
                <td className="cell-mono">{d.relevant_sections}/{d.sections}</td>
                <td className="cell-mono">{money(d.cost_usd)}</td>
                <td>{day(d.created_at)}{d.uploaded_by ? ` · ${d.uploaded_by}` : ''}</td>
                <td className="actions"><Link className="ghost sm" to={`/housing-codes/${d.id}`} onClick={(e) => e.stopPropagation()}>
                  {d.status === 'REVIEW' ? 'Review' : 'Open'}</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="onboarding-cards">
        {!loading && shown.map((d) => (
          <button key={d.id} type="button" className="ob-card ob-card-head" onClick={() => navigate(`/housing-codes/${d.id}`)}>
            <div className="ob-card-main">
              <span className="ob-card-name">{d.title}</span>
              <span className="ob-card-cid">{byJurisdiction.get(d.jurisdiction_id)?.name ?? '—'} · {money(d.cost_usd)}</span>
            </div>
            <span className={`pill ${DOC_STATUS_PILL[d.status]}`}>{DOC_STATUS_LABEL[d.status]}</span>
          </button>
        ))}
      </div>

      {uploading && (
        <HousingCodeUploadSlideIn onClose={() => setUploading(false)}
          onUploaded={(doc) => { setUploading(false); navigate(`/housing-codes/${doc.id}`); }} />
      )}
    </div>
  );
}
