import { err, ok } from '@core/types';
import type { Result } from '@core/types';
import type { ScannerPort } from '@ports/index';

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
    try {
      const [
        { createWorker },
        { default: tesseractWorkerUrl },
        { default: tesseractCoreUrl },
        { default: englishModelUrl },
      ] = await Promise.all([
        import('tesseract.js'),
        import('tesseract.js/dist/worker.min.js?url'),
        import('tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'),
        import('@tesseract.js-data/eng/4.0.0/eng.traineddata.gz?url'),
      ]);
      const worker = await createWorker('eng', 1, {
        workerPath: tesseractWorkerUrl,
        corePath: tesseractCoreUrl,
        langPath: englishModelUrl,
        gzip: true,
      });
      try {
        const result = await worker.recognize(imageData);
        return ok(result.data.text);
      } finally {
        await worker.terminate();
      }
    } catch (cause) {
      return err({ code: 'PARSE_ERROR', message: 'Unable to read text from image.', cause });
    }
  }
}
