import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  editLegalRule, getLegalDocument, legalDocumentAction, listLegalTopics, loadLegalDocumentFile, reviewLegalRules,
  type LegalDocumentDetail, type LegalRule, type LegalRuleStatus, type LegalTopic,
} from '../api/client';
import { toUserMessage } from '../api/errorMessages';
import { usePageHeader, useToast } from '../components/AppShell';
import PdfPreview from '../components/PdfPreview';
import { DOC_STATUS_LABEL, DOC_STATUS_PILL, day, money } from '../utils/housingCodes';

const RULE_PILL: Record<LegalRuleStatus, string> = { DRAFT: 'pending', APPROVED: 'on', REJECTED: 'off' };
const RULE_LABEL: Record<LegalRuleStatus, string> = { DRAFT: 'Draft', APPROVED: 'Approved', REJECTED: 'Rejected' };

/** Edit one rule in place: its statement, and the numbers of a LIMIT rule (checked against the topic's ranges server-side). */
function RuleEditor({ rule, topics, onSaved, onCancel }: {
  rule: LegalRule; topics: LegalTopic[]; onSaved: (r: LegalRule) => void; onCancel: () => void;
}) {
  const [statement, setStatement] = useState(rule.statement);
  const [sectionRef, setSectionRef] = useState(rule.section_ref ?? '');
  const params = topics.find((t) => t.key === rule.topic)?.params ?? [];
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(params.map((p) => [p, rule.parameters[p] != null ? String(rule.parameters[p]) : ''])));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!statement.trim()) { setError('The rule needs a statement.'); return; }
    const parameters: Record<string, number> = {};
    for (const [k, v] of Object.entries(values)) {
      if (v.trim() === '') continue;
      const n = Number(v);
      if (!Number.isFinite(n)) { setError(`${k} must be a number.`); return; }
      parameters[k] = n;
    }
    setSaving(true); setError(null);
    try {
      onSaved(await editLegalRule(rule.id, { statement: statement.trim(), sectionRef: sectionRef.trim(), parameters }));
    } catch (e) {
      setError(toUserMessage(e, 'Could not save the rule'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rule-editor" style={{ display: 'grid', gap: 8 }}>
      {error && <div className="error" role="alert">{error}</div>}
      <textarea value={statement} maxLength={400} rows={3} onChange={(e) => setStatement(e.target.value)} aria-label="Statement" />
      <input value={sectionRef} maxLength={120} placeholder="Section" onChange={(e) => setSectionRef(e.target.value)} aria-label="Section" />
      {rule.kind === 'LIMIT' && params.map((p) => (
        <label key={p} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span className="cell-mono" style={{ minWidth: 120 }}>{p}</span>
          <input inputMode="decimal" value={values[p] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [p]: e.target.value }))} />
        </label>
      ))}
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="sm" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button className="ghost sm" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </div>
  );
}

/**
 * One housing-code document: what the AI agents read (sections, draft rules with their quotes, each agent's run),
 * the admin's review (approve / reject / edit), and Publish — after which its approved rules count in lease checks.
 */
export default function HousingCodeDocumentPage() {
  const { documentId = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [detail, setDetail] = useState<LegalDocumentDetail | null>(null);
  const [topics, setTopics] = useState<LegalTopic[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [showRuns, setShowRuns] = useState(false);
  const [preview, setPreview] = useState(false);

  const load = useCallback(async () => {
    try {
      setDetail(await getLegalDocument(documentId));
      setError(null);
    } catch (e) {
      setError(toUserMessage(e, 'Could not load the document'));
    }
  }, [documentId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { listLegalTopics().then((t) => setTopics(t.topics)).catch(() => setTopics([])); }, []);

  const status = detail?.document.status;
  useEffect(() => {
    if (status !== 'EXTRACTING') return;
    const t = window.setInterval(() => { void load(); }, 3000);
    return () => window.clearInterval(t);
  }, [status, load]);

  usePageHeader({
    title: detail?.document.title ?? 'Housing code',
    subtitle: detail ? `${detail.jurisdiction.name} · ${detail.document.citation ?? detail.document.file_name}` : undefined,
    backLabel: 'Housing Codes',
    onBack: () => navigate('/housing-codes'),
  });

  const topicLabel = useMemo(() => new Map(topics.map((t) => [t.key, t.label])), [topics]);
  const loadFile = useCallback(() => loadLegalDocumentFile(documentId), [documentId]);

  async function review(ids: string[], s: LegalRuleStatus) {
    if (!ids.length) return;
    setBusy(`review-${s}`);
    try {
      await reviewLegalRules(ids, s);
      await load();
    } catch (e) {
      setError(toUserMessage(e, 'Could not update the rules'));
    } finally {
      setBusy(null);
    }
  }

  async function act(action: 'reread' | 'publish' | 'retire') {
    if (action === 'retire' && !window.confirm('Retire this document? Its rules stop counting in lease checks.')) return;
    setBusy(action);
    try {
      await legalDocumentAction(documentId, action);
      toast(action === 'publish' ? 'Published: its approved rules now count in lease checks'
        : action === 'retire' ? 'Retired' : 'Reading the document again');
      await load();
    } catch (e) {
      setError(toUserMessage(e, 'Could not do that'));
    } finally {
      setBusy(null);
    }
  }

  if (!detail) {
    return <div className="content">{error ? <div className="error" role="alert">{error}</div> : <p className="muted">Loading…</p>}</div>;
  }

  const { document: doc, rules, agentRuns } = detail;
  const drafts = rules.filter((r) => r.status === 'DRAFT');
  const approved = rules.filter((r) => r.status === 'APPROVED');
  const isPdf = /\.pdf$/i.test(doc.file_name);

  return (
    <div className="content">
      {error && <div className="error" role="alert">{error}</div>}

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-head">
          <div>
            <div className="card-title">
              <span className={`pill ${DOC_STATUS_PILL[doc.status]}`} data-testid="code-status">{DOC_STATUS_LABEL[doc.status]}</span>
            </div>
            <div className="card-sub">
              {doc.status === 'EXTRACTING' ? 'The AI agents are reading the document into rules…' : doc.status_note
                ?? `${doc.sections} sections, ${doc.relevant_sections} about leases · ${rules.length} rules found`}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {isPdf && <button className="ghost sm" onClick={() => setPreview(true)}>View file</button>}
            {(doc.status === 'REVIEW' || doc.status === 'FAILED') && (
              <button className="ghost sm" disabled={!!busy} onClick={() => void act('reread')}>Read again</button>
            )}
            {doc.status !== 'RETIRED' && doc.status !== 'EXTRACTING' && (
              <button className="ghost sm" disabled={!!busy} onClick={() => void act('retire')}>Retire</button>
            )}
            {(doc.status === 'REVIEW' || doc.status === 'PUBLISHED') && (
              <button className="sm" disabled={!!busy || approved.length === 0} onClick={() => void act('publish')}
                title={approved.length === 0 ? 'Approve at least one rule first' : undefined} data-testid="code-publish">
                {doc.status === 'PUBLISHED' ? 'Publish changes' : 'Publish'}
              </button>
            )}
          </div>
        </div>
        <dl className="detail-grid">
          <div><dt>Jurisdiction</dt><dd>{detail.jurisdiction.name}</dd></div>
          <div><dt>Effective</dt><dd>{doc.effective_date ?? '—'}</dd></div>
          <div><dt>Uploaded</dt><dd>{day(doc.created_at)}{doc.uploaded_by ? ` · ${doc.uploaded_by}` : ''}</dd></div>
          <div><dt>Published</dt><dd>{day(doc.published_at)}{doc.published_by ? ` · ${doc.published_by}` : ''}</dd></div>
          <div><dt>AI reading</dt><dd className="cell-mono">{money(doc.cost_usd)} · {(doc.input_tokens + doc.output_tokens).toLocaleString()} tokens</dd></div>
          <div><dt>Model</dt><dd className="cell-mono">{doc.model ?? '—'}</dd></div>
          {doc.source_url && <div><dt>Source</dt><dd><a href={doc.source_url} target="_blank" rel="noreferrer">Open</a></dd></div>}
          {doc.trace_id && <div><dt>LangSmith trace</dt><dd className="cell-mono">{doc.trace_id}</dd></div>}
        </dl>
      </div>

      <div className="toolbar" style={{ justifyContent: 'space-between' }}>
        <div className="muted">{approved.length} approved · {drafts.length} to review · {rules.length - approved.length - drafts.length} rejected</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="ghost sm" disabled={!drafts.length || !!busy} onClick={() => void review(drafts.map((r) => r.id), 'REJECTED')}>Reject all drafts</button>
          <button className="sm" disabled={!drafts.length || !!busy} onClick={() => void review(drafts.map((r) => r.id), 'APPROVED')}
            data-testid="code-approve-all">Approve all drafts</button>
        </div>
      </div>

      <div className="table-wrap">
        <table className="data-table" data-testid="rules-table">
          <thead><tr><th>Topic</th><th>Rule</th><th>Limits</th><th>Section and quote</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rules.length === 0 ? (
              <tr><td colSpan={6} className="table-empty">{doc.status === 'EXTRACTING' ? 'Reading…' : 'No rules were found in this document.'}</td></tr>
            ) : rules.map((r) => (
              <tr key={r.id} data-testid="rule-row">
                <td className="cell-strong">{topicLabel.get(r.topic) ?? r.topic}<div className="cell-sub cell-mono">{r.kind}</div></td>
                <td style={{ minWidth: 260 }}>
                  {editing === r.id
                    ? <RuleEditor rule={r} topics={topics} onCancel={() => setEditing(null)}
                        onSaved={() => { setEditing(null); void load(); }} />
                    : <>{r.statement}{r.note && <div className="field-error">{r.note}</div>}</>}
                </td>
                <td className="cell-mono">{Object.keys(r.parameters).length
                  ? Object.entries(r.parameters).map(([k, v]) => <div key={k}>{k}: {v}</div>) : '—'}</td>
                <td style={{ maxWidth: 360 }}><div className="cell-mono">{r.section_ref ?? ''}</div>
                  <div className="muted" style={{ fontStyle: 'italic' }}>“{r.quote}”</div></td>
                <td><span className={`pill ${RULE_PILL[r.status]}`}>{RULE_LABEL[r.status]}</span>
                  {r.reviewed_by && <div className="cell-sub">{r.reviewed_by}</div>}</td>
                <td className="actions" style={{ whiteSpace: 'nowrap' }}>
                  {r.status !== 'APPROVED' && <button className="ghost sm" disabled={!!busy} onClick={() => void review([r.id], 'APPROVED')}>Approve</button>}{' '}
                  {r.status !== 'REJECTED' && <button className="ghost sm" disabled={!!busy} onClick={() => void review([r.id], 'REJECTED')}>Reject</button>}{' '}
                  {editing !== r.id && <button className="ghost sm" onClick={() => setEditing(r.id)}>Edit</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <div>
            <div className="card-title">Agent runs</div>
            <div className="card-sub">Every agent's output for this document (also traced in LangSmith when it is set up).</div>
          </div>
          <button className="ghost sm" onClick={() => setShowRuns((v) => !v)}>{showRuns ? 'Hide' : `Show ${agentRuns.length}`}</button>
        </div>
        {showRuns && (
          <div className="table-wrap">
            <table className="data-table" data-testid="agent-runs">
              <thead><tr><th>Agent</th><th>Status</th><th>Model</th><th>Tokens</th><th>Cost</th><th>Time</th><th>Output</th></tr></thead>
              <tbody>
                {agentRuns.map((a) => (
                  <tr key={a.id}>
                    <td className="cell-strong">{a.agent}<div className="cell-sub cell-mono">{a.version}</div></td>
                    <td><span className={`pill ${a.status === 'OK' ? 'on' : 'danger'}`}>{a.status}</span></td>
                    <td className="cell-mono">{a.model ?? '—'}</td>
                    <td className="cell-mono">{(a.input_tokens + a.output_tokens).toLocaleString()}</td>
                    <td className="cell-mono">{money(a.cost_usd)}</td>
                    <td className="cell-mono">{(a.ms / 1000).toFixed(1)} s</td>
                    <td><details><summary className="muted">View</summary>
                      <pre style={{ whiteSpace: 'pre-wrap', maxWidth: 520, maxHeight: 280, overflow: 'auto', fontSize: 11 }}>
                        {a.error ?? JSON.stringify(a.output, null, 2)}</pre></details></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {preview && <PdfPreview title={doc.title} load={loadFile} onClose={() => setPreview(false)} />}
    </div>
  );
}
