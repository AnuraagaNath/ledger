import { useEffect, useRef, useState, type ReactElement } from 'react';
import { parseBillText } from '@core/billParser';
import { CATEGORY_GROUPS, PAYMENT_METHODS } from '@core/categories';
import { toPaise } from '@core/money';
import type { IsoDate, PaymentMethod, TransactionDraft } from '@core/types';
import type { ScannerPort } from '@ports/index';
import { IconCamera, IconFile } from '@ui/components/Icons';
import { ModalSheet } from '@ui/components/ModalSheet';

interface BillScanModalProps {
  readonly open: boolean;
  readonly today: IsoDate;
  readonly defaultMethod: PaymentMethod;
  readonly scanner: ScannerPort;
  readonly onSave: (draft: TransactionDraft) => Promise<boolean>;
  readonly onClose: () => void;
}

export function BillScanModal({
  open,
  today,
  defaultMethod,
  scanner,
  onSave,
  onClose,
}: BillScanModalProps): ReactElement | null {
  const [status, setStatus] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rawText, setRawText] = useState('');
  const [hasResult, setHasResult] = useState(false);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState<IsoDate>(today);
  const [category, setCategory] = useState('Groceries & Supermarket');
  const [method, setMethod] = useState<PaymentMethod>(defaultMethod);
  const [note, setNote] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const expenseCategories = CATEGORY_GROUPS.filter((g) => g.type === 'expense').flatMap(
    (g) => g.subs,
  );

  function stopCamera(): void {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOpen(false);
  }

  const previewUrlRef = useRef<string | null>(null);
  previewUrlRef.current = previewUrl;

  useEffect(() => {
    if (!open) {
      stopCamera();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      setPreviewUrl(null);
      setStatus(null);
      setIsScanning(false);
      setRawText('');
      setHasResult(false);
    }
  }, [open]);

  async function startCamera(nextFacing: 'environment' | 'user' = facing): Promise<void> {
    stopCamera();
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('Camera is unavailable here. Please upload an image or PDF.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
      });
      streamRef.current = stream;
      setFacing(nextFacing);
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      }, 40);
    } catch {
      setStatus('Camera permission denied. Upload a photo or PDF instead.');
    }
  }

  async function processFile(file: File): Promise<void> {
    setIsScanning(true);
    setHasResult(false);
    setStatus('Reading bill privately on your device…');

    if (file.type.startsWith('image/')) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(file));
    } else {
      setPreviewUrl(null);
    }

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const res = isPdf
      ? await scanner.extractPdfText(await file.arrayBuffer())
      : await scanner.extractImageText(file);

    setIsScanning(false);
    if (!res.ok) {
      setStatus(res.error.message);
      return;
    }

    setRawText(res.value);
    const parsed = parseBillText(res.value, today, defaultMethod);
    if (parsed) {
      setAmount(String(parsed.amountPaise / 100));
      setDate(parsed.date);
      setCategory(parsed.category);
      setMethod(parsed.method);
      setNote(parsed.note);
      setStatus('Review the extracted details before saving.');
    } else {
      setAmount('');
      setDate(today);
      setNote('');
      setStatus('Could not detect an amount automatically. Enter it below.');
    }
    setHasResult(true);
  }

  async function captureFrame(): Promise<void> {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    stopCamera();
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], 'receipt.jpg', { type: 'image/jpeg' });
        void processFile(file);
      },
      'image/jpeg',
      0.9,
    );
  }

  async function handleConfirm(): Promise<void> {
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) return;
    const ok = await onSave({
      type: 'expense',
      amountPaise: toPaise(num),
      category,
      method,
      date,
      note: note.trim(),
    });
    if (ok) onClose();
  }

  return (
    <ModalSheet
      open={open}
      title="Scan Purchase Bill"
      subtitle="Processed privately on your device"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-sheet btn-sheet-secondary" onClick={onClose}>
            Cancel
          </button>
          {hasResult && (
            <button
              type="button"
              className="btn-sheet btn-sheet-primary"
              disabled={Number(amount) <= 0}
              onClick={() => void handleConfirm()}
            >
              Save Entry
            </button>
          )}
        </>
      }
    >
      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        <button
          type="button"
          className="btn-soft btn-soft-accent"
          style={{ flex: 1, height: 40 }}
          onClick={() => void startCamera()}
        >
          <IconCamera size={16} />
          Take Photo
        </button>
        <button
          type="button"
          className="btn-soft"
          style={{ flex: 1, height: 40 }}
          onClick={() => fileInputRef.current?.click()}
        >
          <IconFile size={16} />
          Upload PDF / Image
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,.pdf,application/pdf"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void processFile(file);
            e.target.value = '';
          }}
        />
      </div>

      {cameraOpen && (
        <div className="camera-wrap">
          <video ref={videoRef} className="camera-video" autoPlay playsInline muted />
          <div className="camera-controls">
            <button type="button" className="camera-ctl" onClick={stopCamera}>
              Close
            </button>
            <button
              type="button"
              className="camera-shutter"
              aria-label="Capture photo"
              onClick={() => void captureFrame()}
            />
            <button
              type="button"
              className="camera-ctl"
              onClick={() => void startCamera(facing === 'environment' ? 'user' : 'environment')}
            >
              Flip
            </button>
          </div>
        </div>
      )}

      {previewUrl && <img src={previewUrl} alt="Bill preview" className="scan-thumb" />}

      {isScanning && (
        <div style={{ marginBottom: 14 }}>
          <div className="setting-desc">{status}</div>
          <div className="scan-progress">
            <div className="scan-progress-bar" />
          </div>
        </div>
      )}

      {!isScanning && status && (
        <p className="setting-desc" style={{ marginTop: 0, marginBottom: 12 }}>
          {status}
        </p>
      )}

      {hasResult && (
        <div>
          <div className="field-row">
            <div className="field">
              <div className="field-label">
                <span>Amount (₹)</span>
              </div>
              <input
                type="number"
                inputMode="decimal"
                className="input tnum"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
              />
            </div>
            <div className="field">
              <div className="field-label">
                <span>Date</span>
              </div>
              <input
                type="date"
                className="input"
                value={date}
                onChange={(e) => setDate(e.target.value as IsoDate)}
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <div className="field-label">
                <span>Category</span>
              </div>
              <select
                className="select"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {expenseCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <div className="field-label">
                <span>Payment Method</span>
              </div>
              <select
                className="select"
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="field">
            <div className="field-label">
              <span>Merchant / Note</span>
            </div>
            <input
              type="text"
              className="input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Reliance Smart, Apollo Pharmacy"
            />
          </div>
          {rawText && (
            <details style={{ marginTop: 6 }}>
              <summary
                style={{
                  fontSize: 12,
                  color: 'var(--label-tertiary)',
                  cursor: 'pointer',
                  marginBottom: 6,
                }}
              >
                View extracted text
              </summary>
              <textarea className="scan-raw" readOnly value={rawText} />
            </details>
          )}
        </div>
      )}

      {!hasResult && !isScanning && !cameraOpen && (
        <p className="setting-desc" style={{ lineHeight: 1.55 }}>
          Snap a receipt photo or upload a PDF/image invoice. आrthic extracts the amount, date, and
          merchant right on your device so you can review before saving.
        </p>
      )}
    </ModalSheet>
  );
}
