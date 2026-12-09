import { PDFParse } from 'pdf-parse';
import { ErrorCode } from '@ps04/contracts';
import { AppError } from '../middleware/error.js';
import { hasPdfSignature } from '../middleware/upload.js';

export const MAX_PDF_EXTRACT_CHARS = 12_000;
export const MIN_MEANINGFUL_TEXT_CHARS = 40;

export interface PdfExtractResult {
  text: string;
  originalCharCount: number;
  truncated: boolean;
}

export async function extractPdfText(buffer: Buffer): Promise<PdfExtractResult> {
  if (!buffer || buffer.length === 0) {
    throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'Uploaded PDF file is empty');
  }

  if (!hasPdfSignature(buffer)) {
    throw new AppError(
      415,
      ErrorCode.UNSUPPORTED_MEDIA_TYPE,
      'Uploaded file is not a valid PDF document',
    );
  }

  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  let rawText: string;

  try {
    const result = await parser.getText();
    rawText = result.text ?? '';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const name = error instanceof Error ? error.name : '';
    if (/password|encrypt/i.test(message) || /PasswordException/i.test(name)) {
      throw new AppError(
        400,
        ErrorCode.VALIDATION_ERROR,
        'Encrypted or password-protected PDFs are not supported',
      );
    }
    throw new AppError(
      400,
      ErrorCode.VALIDATION_ERROR,
      'Malformed or unreadable PDF file. Please upload a valid text-based PDF.',
    );
  } finally {
    await parser.destroy().catch(() => undefined);
  }

  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
  const meaningfulChars = normalized.replace(/[^a-zA-Z0-9\p{L}\p{N}]/gu, '');

  if (meaningfulChars.length < MIN_MEANINGFUL_TEXT_CHARS) {
    throw new AppError(
      400,
      ErrorCode.VALIDATION_ERROR,
      'PDF contains too little extractable text (it may be scanned or image-only). Please upload a text-based PDF or enter a topic.',
    );
  }

  const truncated = normalized.length > MAX_PDF_EXTRACT_CHARS;
  const text = truncated ? normalized.slice(0, MAX_PDF_EXTRACT_CHARS) : normalized;

  return {
    text,
    originalCharCount: normalized.length,
    truncated,
  };
}
