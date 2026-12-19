import { extractText } from "unpdf";

export async function extractPdfText(pdfBytes: Buffer | Uint8Array): Promise<string> {
  const bytes = new Uint8Array(pdfBytes);
  const result = await extractText(bytes, { mergePages: true });
  return result.text;
}
