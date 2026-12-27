import { err, ok } from '@core/types';
import type { Result } from '@core/types';
import type { ScannerPort } from '@ports/index';

const MAX_OCR_DIMENSION = 1800;
const OCR_TIMEOUT_MS = 45_000;

async function prepareImageForOcr(imageData: Blob | Uint8Array): Promise<Blob | Uint8Array> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return imageData;
  }

  try {
    const blob =
      imageData instanceof Blob
        ? imageData
        : new Blob([
            imageData.buffer.slice(
              imageData.byteOffset,
              imageData.byteOffset + imageData.byteLength,
            ) as ArrayBuffer,
          ]);
    const bitmap = await createImageBitmap(blob);
    try {
      const { width, height } = bitmap;
      const longestSide = Math.max(width, height);
      if (longestSide <= MAX_OCR_DIMENSION) {
        return imageData;
      }

      const scale = MAX_OCR_DIMENSION / longestSide;
      const targetWidth = Math.max(1, Math.round(width * scale));
      const targetHeight = Math.max(1, Math.round(height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return imageData;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
      ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);

      const resized = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/jpeg', 0.9);
      });
      return resized ?? imageData;
    } finally {
      bitmap.close();
    }
  } catch {
    return imageData;
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(message));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export class WebScannerAdapter implements ScannerPort {
  async extractPdfText(file: ArrayBuffer): Promise<Result<string>> {
    try {
      const [pdfjsLib, { default: pdfWorkerUrl }] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ]);
      pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      const pdf = await pdfjsLib.getDocument({ data: file }).promise;
      let text = '';
      const pages = Math.min(pdf.numPages, 3);
      for (let pageNumber = 1; pageNumber <= pages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        text += `${content.items.map((item) => ('str' in item ? item.str : '')).join(' ')}\n`;
      }
      return ok(text);
    } catch (cause) {
      return err({ code: 'PARSE_ERROR', message: 'Unable to read PDF bill.', cause });
    }
  }

  async extractImageText(imageData: Blob | Uint8Array): Promise<Result<string>> {
    let worker: { terminate: () => Promise<unknown> } | null = null;
    try {
      const [
        { createWorker },
        { default: tesseractWorkerUrl },
        { default: tesseractCoreUrl },
        preparedImage,
      ] = await Promise.all([
        import('tesseract.js'),
        import('tesseract.js/dist/worker.min.js?url'),
        import('tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'),
        prepareImageForOcr(imageData),
      ]);

      const langBasePath = `${import.meta.env.BASE_URL}tessdata`;

      let rejectWorkerError: ((error: Error) => void) | null = null;
      const workerErrorPromise = new Promise<never>((_resolve, reject) => {
        rejectWorkerError = reject;
      });

      const createdWorker = await withTimeout(
        Promise.race([
          createWorker('eng', 1, {
            workerPath: tesseractWorkerUrl,
            corePath: tesseractCoreUrl,
            langPath: langBasePath,
            gzip: true,
            errorHandler: (workerErr: unknown) => {
              const message = workerErr instanceof Error ? workerErr.message : String(workerErr);
              rejectWorkerError?.(new Error(message));
            },
          }),
          workerErrorPromise,
        ]),
        OCR_TIMEOUT_MS,
        'OCR engine timed out while initializing.',
      );
      worker = createdWorker;

      const result = await withTimeout(
        Promise.race([createdWorker.recognize(preparedImage), workerErrorPromise]),
        OCR_TIMEOUT_MS,
        'OCR timed out while reading the image.',
      );
      return ok(result.data.text);
    } catch (cause) {
      const message =
        cause instanceof Error && cause.message.includes('timed out')
          ? 'Scanning took too long. Try a clearer or cropped photo, or enter the details manually.'
          : 'Unable to read text from image.';
      return err({ code: 'PARSE_ERROR', message, cause });
    } finally {
      if (worker) {
        await worker.terminate().catch(() => undefined);
      }
    }
  }
}
