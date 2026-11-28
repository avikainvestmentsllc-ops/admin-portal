import { useRef, useState, type FormEvent } from 'react';
import { uploadLegalDocument, type JurisdictionLevel, type LegalDocument } from '../api/client';
import { toUserMessage } from '../api/errorMessages';
import { US_STATE_CODES } from '../utils/usStates';

const ACCEPT = '.pdf,.docx,.txt,.html,.htm,application/pdf';
const MAX_MB = 20;

type Errors = Partial<Record<'file' | 'title' | 'state' | 'city' | 'sourceUrl', string>>;

/**
 * Upload one housing-code document (a statute chapter, a city ordinance, a federal rule) for a jurisdiction. The
 * AI agents read it in the background into draft rules for review; nothing is used in lease checks until published.
 */
export default function HousingCodeUploadSlideIn({ onClose, onUploaded, initial }: {
  onClose: () => void;
  onUploaded: (doc: LegalDocument) => void;
  initial?: { level?: JurisdictionLevel; state?: string | null; city?: string | null };
}) {
  const [level, setLevel] = useState<JurisdictionLevel>(initial?.level ?? 'STATE');
  const [state, setState] = useState(initial?.state ?? '');
  const [city, setCity] = useState(initial?.city ?? '');
  const [title, setTitle] = useState('');
  const [citation, setCitation] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  function clear(k: keyof Errors) { setErrors((e) => ({ ...e, [k]: undefined })); }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next: Errors = {};
    if (!file) next.file = 'Choose the code document.';
    else if (!/\.(pdf|docx|txt|html?)$/i.test(file.name)) next.file = 'Upload a PDF, Word (.docx), HTML or text file.';
    else if (file.size > MAX_MB * 1024 * 1024) next.file = `The file is larger than ${MAX_MB} MB.`;
    if (!title.trim()) next.title = 'Give the document a title.';
    if (level !== 'FEDERAL' && !state) next.state = 'Choose the state.';
    if (level === 'CITY' && !city.trim()) next.city = 'Enter the city.';
    else if (level === 'CITY' && !/^[A-Za-z][A-Za-z .'-]{1,59}$/.test(city.trim())) next.city = 'Letters, spaces, dots and dashes only.';
    if (sourceUrl.trim() && !/^https?:\/\/\S+$/i.test(sourceUrl.trim())) next.sourceUrl = 'Enter a full link starting with https://';
    setErrors(next);
    if (Object.keys(next).length || !file) return;
    setSaving(true); setError(null);
    try {
      const doc = await uploadLegalDocument({
        file, level, title, citation, sourceUrl, effectiveDate: effectiveDate || undefined,
        state: level === 'FEDERAL' ? undefined : state, city: level === 'CITY' ? city : undefined,
      });
      onUploaded(doc);
    } catch (err) {
      setError(toUserMessage(err, 'Could not upload the document'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="slide-overlay">
      <aside className="slide-panel">
        <div className="slide-head">
          <h3>Upload housing code</h3>
          <button className="ghost" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <form className="slide-body" onSubmit={submit} noValidate>
          {error && <div className="error" role="alert">{error}</div>}
          <fieldset>
            <legend>Jurisdiction</legend>
            <label>Level
              <select value={level} onChange={(e) => setLevel(e.target.value as JurisdictionLevel)} data-testid="code-level">
                <option value="FEDERAL">Federal</option>
                <option value="STATE">State</option>
                <option value="CITY">City</option>
              </select>
            </label>
            {level !== 'FEDERAL' && (
              <label>State
                <select value={state} aria-invalid={!!errors.state} data-testid="code-state"
                  onChange={(e) => { setState(e.target.value); clear('state'); }}>
                  <option value="">Choose…</option>
                  {US_STATE_CODES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                {errors.state && <span className="field-error">{errors.state}</span>}
              </label>
            )}
            {level === 'CITY' && (
              <label>City
                <input value={city} maxLength={60} aria-invalid={!!errors.city} placeholder="e.g. Fort Worth" data-testid="code-city"
                  onChange={(e) => { setCity(e.target.value); clear('city'); }} />
                {errors.city && <span className="field-error">{errors.city}</span>}
              </label>
            )}
          </fieldset>
          <fieldset>
            <legend>Document</legend>
            <label>File
              <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button type="button" className="ghost sm" onClick={() => input.current?.click()} data-testid="code-pick">
                  {file ? 'Replace file' : 'Choose file'}
                </button>
                <span className="muted">{file?.name ?? `PDF, Word, HTML or text · up to ${MAX_MB} MB`}</span>
              </span>
              <input ref={input} type="file" accept={ACCEPT} hidden data-testid="code-file"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); clear('file'); }} />
              {errors.file && <span className="field-error">{errors.file}</span>}
            </label>
            <label>Title
              <input value={title} maxLength={200} aria-invalid={!!errors.title} placeholder="e.g. Texas Property Code, Chapter 92"
                data-testid="code-title" onChange={(e) => { setTitle(e.target.value); clear('title'); }} />
              {errors.title && <span className="field-error">{errors.title}</span>}
            </label>
            <label>Citation (optional)
              <input value={citation} maxLength={200} placeholder="e.g. Tex. Prop. Code ch. 92" onChange={(e) => setCitation(e.target.value)} />
            </label>
            <label>Source link (optional)
              <input value={sourceUrl} maxLength={500} aria-invalid={!!errors.sourceUrl} placeholder="https://"
                onChange={(e) => { setSourceUrl(e.target.value); clear('sourceUrl'); }} />
              {errors.sourceUrl && <span className="field-error">{errors.sourceUrl}</span>}
            </label>
            <label>Effective date (optional)
              <input type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
            </label>
            <p className="muted" style={{ gridColumn: '1 / -1', margin: 0 }}>
              The AI reads the document into draft rules, each with its section and a quote. Review and approve them, then
              publish: only published, approved rules are used to check leases.
            </p>
          </fieldset>
          <div className="slide-actions">
            <button type="button" className="ghost" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" disabled={saving} data-testid="code-upload">{saving ? 'Uploading…' : 'Upload and read'}</button>
          </div>
        </form>
      </aside>
    </div>
  );
}
