import { err, ok } from '@core/types';
import type { Result } from '@core/types';
import type { ScannerPort } from '@ports/index';

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

export class WebScannerAdapter implements ScannerPort {
  async extractPdfText(file: ArrayBuffer): Promise<Result<string>> {
    try {
      await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
      const w = window as unknown as {
        pdfjsLib: {
          GlobalWorkerOptions: { workerSrc: string };
          getDocument: (src: { data: ArrayBuffer }) => {
            promise: Promise<{
              numPages: number;
              getPage: (n: number) => Promise<{
                getTextContent: () => Promise<{ items: Array<{ str: string }> }>;
              }>;
            }>;
          };
        };
      };
      w.pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      const pdf = await w.pdfjsLib.getDocument({ data: file }).promise;
      let text = '';
      const pages = Math.min(pdf.numPages, 3);
      for (let p = 1; p <= pages; p += 1) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        text += `${content.items.map((it) => it.str).join(' ')}\n`;
      }
      return ok(text);
    } catch (cause) {
      return err({ code: 'PARSE_ERROR', message: 'Unable to read PDF bill.', cause });
    }
  }

  async extractImageText(imageData: Blob | Uint8Array): Promise<Result<string>> {
    try {
      await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
      const w = window as unknown as {
        Tesseract: { recognize: (src: Blob | Uint8Array, lang: string) => Promise<{ data: { text: string } }> };
      };
      const result = await w.Tesseract.recognize(imageData, 'eng');
      return ok(result.data.text);
    } catch (cause) {
      return err({ code: 'PARSE_ERROR', message: 'Unable to read text from image.', cause });
    }
  }
}
