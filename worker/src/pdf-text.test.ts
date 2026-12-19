import { describe, expect, it } from "vitest";
import { extractPdfText } from "./pdf-text.ts";

function buildMinimalPdf(text: string): Buffer {
  const escaped = text.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
  const stream = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, "ascii")} >>\nstream\n${stream}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];

  const header = "%PDF-1.4\n";
  const offsets: number[] = [];
  let body = "";
  let cursor = Buffer.byteLength(header, "ascii");
  for (const obj of objects) {
    offsets.push(cursor);
    body += obj;
    cursor += Buffer.byteLength(obj, "ascii");
  }

  const xrefOffset = cursor;
  const xrefLines = [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n `),
  ];
  const trailer = `\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(`${header}${body}${xrefLines.join("\n")}${trailer}`, "ascii");
}

describe("extractPdfText (unpdf v3)", () => {
  it("extracts text from a real PDF and allows sequential reuse of the same source buffer", async () => {
    const pdfBuffer = buildMinimalPdf("Hello Financial Coach");

    const firstPass = await extractPdfText(pdfBuffer);
    const secondPass = await extractPdfText(pdfBuffer);

    expect(firstPass).toContain("Hello Financial Coach");
    expect(secondPass).toContain("Hello Financial Coach");
  });
});
