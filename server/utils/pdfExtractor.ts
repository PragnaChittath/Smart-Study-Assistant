
import './domPolyfill.ts';
import { getPath } from 'pdf-parse/worker';
import { PDFParse } from 'pdf-parse';

// Explicitly configure the PDF.js worker for Vercel.
PDFParse.setWorker(getPath());

export interface PdfExtractionResult {
  success: boolean;
  text: string;
  pageCount: number;
  isScanned: boolean;
  errorMessage?: string;
}

export async function extractTextFromPdf(
  pdfBuffer: Buffer,
  fileName = 'document.pdf'
): Promise<PdfExtractionResult> {
  if (
    pdfBuffer.length < 5 ||
    pdfBuffer.subarray(0, 4).toString() !== '%PDF'
  ) {
    return {
      success: false,
      text: '',
      pageCount: 0,
      isScanned: false,
      errorMessage: `The file "${fileName}" does not appear to be a valid PDF document.`,
    };
  }

  const parser = new PDFParse({ data: pdfBuffer });

  try {
    const result = await parser.getText();

    const cleanedText = (result.text || '')
      .replace(/--\s*\d+\s+of\s+\d+\s*--/gi, '')
      .replace(/\r\n/g, '\n')
      .trim();

    const pageCount = result.total || result.pages?.length || 1;

    if (!cleanedText) {
      return {
        success: false,
        text: '',
        pageCount,
        isScanned: true,
        errorMessage: `The uploaded PDF "${fileName}" appears to be scanned or image-only. OCR is required. Please upload selectable-text PDFs or page images.`,
      };
    }

    return {
      success: true,
      text: cleanedText,
      pageCount,
      isScanned: false,
    };
  } catch (err: any) {
    const message = err?.message || 'Unknown PDF parsing failure';

    return {
      success: false,
      text: '',
      pageCount: 0,
      isScanned: false,
      errorMessage: `Could not extract text from PDF "${fileName}": ${message}`,
    };
  } finally {
    try {
      await parser.destroy();
    } catch {
      // Resource cleanup
    }
  }
}
