import './domPolyfill.ts';
import { PDFParse } from 'pdf-parse';

export interface PdfExtractionResult {
  success: boolean;
  text: string;
  pageCount: number;
  isScanned: boolean;
  errorMessage?: string;
}

/**
 * Extracts embedded text from a PDF file buffer using pdf-parse.
 * Reliably detects scanned or image-only PDFs and provides informative user messaging.
 */
export async function extractTextFromPdf(
  pdfBuffer: Buffer,
  fileName = 'document.pdf'
): Promise<PdfExtractionResult> {
  // Check minimum PDF header signature (%PDF-)
  if (pdfBuffer.length < 5 || pdfBuffer.subarray(0, 4).toString() !== '%PDF') {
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
    // Clean out synthetic page number artifacts like "-- 1 of 5 --"
    const cleanedText = (result.text || '')
      .replace(/--\s*\d+\s+of\s+\d+\s*--/gi, '')
      .replace(/\r\n/g, '\n')
      .trim();

    const pageCount = result.total || result.pages?.length || 1;

    // If no meaningful text could be extracted from the PDF pages
    if (!cleanedText || cleanedText.length === 0) {
      return {
        success: false,
        text: '',
        pageCount,
        isScanned: true,
        errorMessage: `The uploaded PDF "${fileName}" appears to be a scanned document or image-only PDF without embedded selectable text. Scanned PDFs require Optical Character Recognition (OCR), which is not supported for PDF files. Please upload the pages as image files (PNG or JPG) or export a text-selectable PDF.`,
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
