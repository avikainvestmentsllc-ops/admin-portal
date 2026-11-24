import { useMemo, useState } from 'react';
import { previewMasking, type MaskPreview } from '../api/client';
import { toUserMessage } from '../api/errorMessages';
import { usePageHeader } from '../components/AppShell';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT = 200_000;
const ACCEPT = '.pdf,.docx,.doc,.jpg,.jpeg,.png,.webp,.heic';

const RULE_LABEL: Record<string, string> = {
  SSN_APPLICANT: "Applicant's SSN (entered above)",
  SSN_ALREADY_MASKED: 'SSN already partly hidden',
  SSN: 'SSN pattern (123-45-6789)',
  SSN_NINE_DIGITS: 'Bare 9-digit number',
  DOB_APPLICANT: "Applicant's date of birth (entered above)",
  DOB_LABELLED: 'Labelled date of birth',
  ACCOUNT_LABELLED: 'Labelled account / routing / card number',
  CARD_NUMBER: 'Card-style number (groups of 4)',
  LONG_NUMBER: 'Long number (10+ digits)',
};

const CATEGORY_LABEL: Record<string, string> = { SSN: 'SSN', DATE_OF_BIRTH: 'Date of birth', ACCOUNT_NUMBER: 'Account no.' };

const SKIPPED_LABEL: Record<string, string> = {
  PDF_ENCRYPTED: 'The PDF is password-protected — a review skips it.',
  HEIC_UNSUPPORTED: 'HEIC photos cannot be read — a review skips them.',
  DOC_UNSUPPORTED: 'Old Word (.doc) files cannot be read — a review skips them.',
  UNSUPPORTED_TYPE: 'This file type cannot be read — a review skips it.',
  UNREADABLE: 'The file could not be opened — a review skips it.',
  NO_TEXT: 'No readable text — a review sends nothing for it.',
  SCANNED_NOT_SENT: 'Only scanned pages, past the image limit — a review sends nothing for it.',
  EMPTY: 'The file is empty.',
  IMAGE_TOO_LARGE: 'The image is larger than 4 MB — a review skips it.',
};

const SENT_AS: Record<string, { label: string; pill: string }> = {
  TEXT: { label: 'Text — masked', pill: 'on' },
  IMAGE: { label: 'Image — not masked', pill: 'danger' },
  NOT_SENT: { label: 'Not sent', pill: 'off' },
};

/** Marks what the masking put in (green) in the masked text. */
const MASKED_TOKEN = /(XXX-XX-\d{4}|\[DATE OF BIRTH REMOVED\]|\*{4}\d{1,4})/g;

function Highlighted({ text }: { text: string }) {
  const parts = text.split(MASKED_TOKEN);
  return <>{parts.map((p, i) => (i % 2 === 1 ? <mark key={i}>{p}</mark> : <span key={i}>{p}</span>))}</>;
}

/** Marks in the original what the masking found (red). */
function Found({ text, found }: { text: string; found: string[] }) {
  const unique = Array.from(new Set(found.filter(Boolean))).sort((a, b) => b.length - a.length);
  if (unique.length === 0) return <>{text}</>;
  const re = new RegExp(`(${unique.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  const parts = text.split(re);
  return <>{parts.map((p, i) => (unique.includes(p) ? <mark key={i} className="found">{p}</mark> : <span key={i}>{p}</span>))}</>;
}

/**
 * Tools › Masking test. Runs pasted text or a document through exactly what the AI application review does before
 * anything is sent — the same extraction and masking in rental-service — and shows what it found, what it sent, and
 * which pages would go as images (those cannot be masked). Nothing is sent to an AI provider and nothing is saved.
 */
export default function MaskingTestPage() {
  usePageHeader({ title: 'Masking test', subtitle: 'See what the AI application review masks before anything is sent' });

  const [mode, setMode] = useState<'text' | 'file'>('text');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [knownSsn, setKnownSsn] = useState('');
  const [knownDob, setKnownDob] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MaskPreview | null>(null);

  const ssnDigits = knownSsn.replace(/\D/g, '');
  const errors = {
    input: mode === 'text'
      ? (!text.trim() ? 'Paste some text to test.' : text.length > MAX_TEXT ? 'Paste at most 200,000 characters.' : '')
      : (!file ? 'Choose a document to test.' : file.size > MAX_FILE_BYTES ? 'Choose a file of 10 MB or less.' : ''),
    ssn: knownSsn.trim() && ssnDigits.length !== 9 ? 'Enter all 9 digits, e.g. 123-45-6789, or leave it blank.' : '',
  };
  const invalid = Object.values(errors).some(Boolean);

  async function run() {
    if (invalid) { setShowErrors(true); return; }
    setRunning(true);
    setError(null);
    try {
      setResult(await previewMasking({ text: mode === 'text' ? text : undefined, file: mode === 'file' ? file : null, knownSsn, knownDob }));
    } catch (e) {
      setResult(null);
      setError(toUserMessage(e, 'The masking test could not run'));
    } finally {
      setRunning(false);
    }
  }

  const found = useMemo(() => (result?.changes ?? []).map((c) => c.found), [result]);
  const imagePages = result?.pages.filter((p) => p.sentAs === 'IMAGE').length ?? 0;

  return (
    <div className="content mask-test" data-testid="masking-test">
      <div className="info-note">
        Nothing here is sent to an AI provider and nothing is saved. The text or file goes to rental-service, runs through the same
        extraction and masking an AI application review uses, and the result comes straight back to this page.
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">What to test</div>
            <div className="card-sub">Paste text, or upload a document as an applicant would (PDF, Word, photo).</div>
          </div>
          <div className="mask-tabs" role="tablist">
            <button type="button" className={mode === 'text' ? 'on' : ''} onClick={() => { setMode('text'); setShowErrors(false); }} data-testid="mask-mode-text">Paste text</button>
            <button type="button" className={mode === 'file' ? 'on' : ''} onClick={() => { setMode('file'); setShowErrors(false); }} data-testid="mask-mode-file">Upload document</button>
          </div>
        </div>
        <div className="mask-form">
          {mode === 'text' ? (
            <label>Text
              <textarea value={text} onChange={(e) => setText(e.target.value)} aria-invalid={showErrors && !!errors.input}
                placeholder={'Employee: Jane Doe   SSN 123-45-6789   DOB 03/04/1990\nDirect deposit to account 000123456789012'} data-testid="mask-text" />
              {showErrors && errors.input && <span className="field-error">{errors.input}</span>}
            </label>
          ) : (
            <label>Document
              <input type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-invalid={showErrors && !!errors.input} data-testid="mask-file" />
              <span className="field-hint">Up to 10 MB. Scanned pages are shown below — they go to the AI as images, unmasked.</span>
              {showErrors && errors.input && <span className="field-error">{errors.input}</span>}
            </label>
          )}
          <div className="row-2">
            <label>Applicant SSN (optional)
              <input value={knownSsn} inputMode="numeric" placeholder="123-45-6789" autoComplete="off"
                onChange={(e) => setKnownSsn(e.target.value)} aria-invalid={showErrors && !!errors.ssn} data-testid="mask-ssn" />
              {showErrors && errors.ssn
                ? <span className="field-error">{errors.ssn}</span>
                : <span className="field-hint">A review knows the applicant's SSN and finds it in any spelling, even split across lines.</span>}
            </label>
            <label>Applicant date of birth (optional)
              <input type="date" value={knownDob} onChange={(e) => setKnownDob(e.target.value)} data-testid="mask-dob" />
              <span className="field-hint">Found in any common format, labelled or not.</span>
            </label>
          </div>
          {error && <div className="error" role="alert">{error}</div>}
          <div>
            <button type="button" className="ghost primary" onClick={run} disabled={running} data-testid="mask-run">
              {running ? 'Testing…' : 'Test masking'}
            </button>
          </div>
        </div>
      </section>

      {result && (
        <>
          <div className="mask-tiles" data-testid="mask-summary">
            <div className="tile"><div><div className="tile-value">{result.counts.ssn}</div><div className="tile-label">SSNs masked</div></div></div>
            <div className="tile"><div><div className="tile-value">{result.counts.dateOfBirth}</div><div className="tile-label">Birth dates masked</div></div></div>
            <div className="tile"><div><div className="tile-value">{result.counts.accountNumber}</div><div className="tile-label">Account numbers masked</div></div></div>
            {result.mode === 'DOCUMENT' && (
              <div className="tile"><div><div className="tile-value">{imagePages}</div><div className="tile-label">Pages sent as images (unmasked)</div></div></div>
            )}
          </div>

          {result.skipped && <div className="error" role="alert">{SKIPPED_LABEL[result.skipped] ?? result.skipped}</div>}
          {result.truncated && <div className="notice">The text is longer than 40,000 characters; a review sends only the first 40,000 (after masking).</div>}

          <section className="card">
            <div className="card-head"><div>
              <div className="card-title">Before and after</div>
              <div className="card-sub">Red: what the masking found. Green: what a review sends in its place. Names and addresses are not masked.</div>
            </div></div>
            <div className="mask-compare">
              <div>
                <div className="detail-label">{result.mode === 'DOCUMENT' ? 'Text pulled from the document' : 'Original'}</div>
                <div className="mask-pane" data-testid="mask-original"><Found text={result.original || '—'} found={found} /></div>
              </div>
              <div>
                <div className="detail-label">What a review sends</div>
                <div className="mask-pane" data-testid="mask-masked"><Highlighted text={result.masked || '—'} /></div>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-head"><div>
              <div className="card-title">Changes ({result.changes.length})</div>
              <div className="card-sub">Every replacement, in the order the rules ran.</div>
            </div></div>
            {result.changes.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>Nothing was masked.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table" data-testid="mask-changes">
                  <thead><tr><th>Rule</th><th>Kind</th><th>Found</th><th>Replaced with</th></tr></thead>
                  <tbody>
                    {result.changes.map((c, i) => (
                      <tr key={i}>
                        <td>{RULE_LABEL[c.rule] ?? c.rule}</td>
                        <td><span className="pill info">{CATEGORY_LABEL[c.category] ?? c.category}</span></td>
                        <td className="cell-mono">{c.found.replace(/\s+/g, ' ')}</td>
                        <td className="cell-mono">{c.replacedWith}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {result.mode === 'DOCUMENT' && result.pages.length > 0 && (
            <section className="card">
              <div className="card-head"><div>
                <div className="card-title">Pages ({result.totalPages}{result.totalPages > result.pages.length ? `, first ${result.pages.length} read` : ''})</div>
                <div className="card-sub">A page with text is masked and sent as text. A page with no text (a scan or photo) is sent as an image, which cannot be masked.</div>
              </div></div>
              <div className="table-wrap">
                <table className="data-table" data-testid="mask-pages">
                  <thead><tr><th>Page</th><th>Sent as</th><th>Characters of text</th></tr></thead>
                  <tbody>
                    {result.pages.map((p) => (
                      <tr key={p.page}>
                        <td className="cell-mono">{p.page}</td>
                        <td><span className={`pill ${SENT_AS[p.sentAs]?.pill ?? 'off'}`}>{SENT_AS[p.sentAs]?.label ?? p.sentAs}</span></td>
                        <td className="cell-mono">{p.textChars}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {result.images.length > 0 && (
                <div className="mask-pages" style={{ marginTop: 14 }}>
                  {result.images.map((img) => (
                    <figure key={img.page} style={{ margin: 0 }}>
                      <img src={`data:${img.mimeType};base64,${img.base64}`} alt={`Page ${img.page} as sent`} />
                      <figcaption className="field-hint">Page {img.page} — sent exactly like this, unmasked</figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
