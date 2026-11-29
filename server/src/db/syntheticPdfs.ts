import fs from 'node:fs';
import path from 'node:path';
import { getRepoRoot } from '../db/connection.js';

export interface SyntheticPdfPage {
  pageNumber: number;
  lines: Array<{
    lineNumber: number;
    text: string;
  }>;
}

export interface SyntheticPdfFixture {
  applicationId: string;
  fileName: string;
  syntheticLabel: string;
  pages: SyntheticPdfPage[];
}

export function getPdfFixturesDir(): string {
  return path.join(getRepoRoot(), 'data', 'pdfs');
}

function buildMinimalPdfBytes(title: string, lines: string[]): Buffer {
  const safe = (s: string) =>
    s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const textOps = lines
    .map((line, idx) => `BT /F1 10 Tf 50 ${760 - idx * 16} Td (${safe(line)}) Tj ET`)
    .join('\n');
  const stream = textOps;

  const objects: string[] = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(stream, 'utf8')} >> stream\n${stream}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];

  let body = `%PDF-1.4\n% ${safe(title)}\n`;
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += obj;
  }
  const xrefPos = Buffer.byteLength(body, 'utf8');
  body += `xref\n0 ${objects.length + 1}\n`;
  body += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(body, 'utf8');
}

export const SYNTHETIC_PDF_FIXTURES: Record<string, SyntheticPdfFixture> = {
  'CV-2026-4104': {
    applicationId: 'CV-2026-4104',
    fileName: 'CV-2026-4104_synthetic_lab_report.pdf',
    syntheticLabel: 'SYNTHETIC DIAGNOSTIC PDF — DEMO FIXTURE ONLY (NOT A REAL PATIENT RECORD)',
    pages: [
      {
        pageNumber: 1,
        lines: [
          { lineNumber: 1, text: 'SYNTHETIC DIAGNOSTIC PDF — DEMO FIXTURE ONLY' },
          { lineNumber: 2, text: 'Crestview Partner Lab Panel (Synthetic) | Case: CV-2026-4104' },
          { lineNumber: 3, text: 'Applicant: Priya Nair (Masked) | Age: 38 | Channel: Bancassurance' },
          { lineNumber: 4, text: '---------------------------------------------------------------' },
          { lineNumber: 5, text: 'TEST NAME                  RESULT        UNIT       REF RANGE' },
          { lineNumber: 6, text: 'Fasting Blood Glucose      96            mg/dL      70 - 100' },
          { lineNumber: 7, text: 'HbA1c (HPLC)               5.6           %          4.0 - 5.6  [LOW SCAN CONTRAST]' },
          { lineNumber: 8, text: 'Serum Creatinine           0.88          mg/dL      0.60 - 1.20' },
          { lineNumber: 9, text: 'End of Page 1 — Synthetic Lab Report' },
        ],
      },
    ],
  },
  'CV-2026-4107': {
    applicationId: 'CV-2026-4107',
    fileName: 'CV-2026-4107_synthetic_lab_report.pdf',
    syntheticLabel: 'SYNTHETIC DIAGNOSTIC PDF — DEMO FIXTURE ONLY (NOT A REAL PATIENT RECORD)',
    pages: [
      {
        pageNumber: 1,
        lines: [
          { lineNumber: 1, text: 'SYNTHETIC DIAGNOSTIC PDF — DEMO FIXTURE ONLY' },
          { lineNumber: 2, text: 'Crestview Partner Lab Panel (Synthetic) | Case: CV-2026-4107' },
          { lineNumber: 3, text: 'Applicant: Applicant V.R. (Masked) | Age: 44 | Channel: Online' },
          { lineNumber: 4, text: '---------------------------------------------------------------' },
          { lineNumber: 5, text: 'Cholesterol Total          212           mg/dL      < 200' },
          { lineNumber: 6, text: 'Serum Creatinine           1.05          mg/dL      0.60 - 1.20 [BLURRED LINE]' },
          { lineNumber: 7, text: 'End of Page 1 — Synthetic Lab Report' },
        ],
      },
    ],
  },
  'CV-2026-4108': {
    applicationId: 'CV-2026-4108',
    fileName: 'CV-2026-4108_synthetic_lab_report.pdf',
    syntheticLabel: 'SYNTHETIC DIAGNOSTIC PDF — DEMO FIXTURE ONLY (NOT A REAL PATIENT RECORD)',
    pages: [
      {
        pageNumber: 1,
        lines: [
          { lineNumber: 1, text: 'SYNTHETIC DIAGNOSTIC PDF — DEMO FIXTURE ONLY' },
          { lineNumber: 2, text: 'Crestview Partner Lab Panel (Synthetic) | Case: CV-2026-4108' },
          { lineNumber: 3, text: 'Applicant: Applicant T.B. (Masked) | Age: 29 | Channel: Bancassurance' },
          { lineNumber: 4, text: 'Fasting Blood Glucose      89            mg/dL      70 - 100' },
          { lineNumber: 5, text: 'HbA1c (HPLC)               5.2           %          4.0 - 5.6' },
        ],
      },
    ],
  },
  'CV-2026-4110': {
    applicationId: 'CV-2026-4110',
    fileName: 'CV-2026-4110_synthetic_lab_report.pdf',
    syntheticLabel: 'SYNTHETIC DIAGNOSTIC PDF — DEMO FIXTURE ONLY (NOT A REAL PATIENT RECORD)',
    pages: [
      {
        pageNumber: 1,
        lines: [
          { lineNumber: 1, text: 'SYNTHETIC DIAGNOSTIC PDF — DEMO FIXTURE ONLY' },
          { lineNumber: 2, text: 'Crestview Partner Lab Panel (Synthetic) | Case: CV-2026-4110' },
          { lineNumber: 3, text: 'Applicant: Applicant P.S. (Masked) | Age: 41 | Channel: Bancassurance' },
          { lineNumber: 4, text: 'Fasting Blood Glucose      92            mg/dL      70 - 100' },
          { lineNumber: 5, text: 'HbA1c (HPLC)               5.4           %          4.0 - 5.6' },
        ],
      },
    ],
  },
  'CV-2026-4112': {
    applicationId: 'CV-2026-4112',
    fileName: 'CV-2026-4112_synthetic_lab_report.pdf',
    syntheticLabel: 'SYNTHETIC DIAGNOSTIC PDF — DEMO FIXTURE ONLY (NOT A REAL PATIENT RECORD)',
    pages: [
      {
        pageNumber: 1,
        lines: [
          { lineNumber: 1, text: 'SYNTHETIC DIAGNOSTIC PDF — DEMO FIXTURE ONLY' },
          { lineNumber: 2, text: 'Crestview Partner Lab Panel (Synthetic) | Case: CV-2026-4112' },
          { lineNumber: 3, text: 'Applicant: Applicant M.K. (Masked) | Age: 37 | Channel: Agency' },
          { lineNumber: 4, text: 'Fasting Blood Glucose      94            mg/dL      70 - 100' },
          { lineNumber: 5, text: 'Cholesterol Total          184           mg/dL      < 200' },
        ],
      },
    ],
  },
};

export function writeSyntheticPdfFiles(dir = getPdfFixturesDir()): void {
  fs.mkdirSync(dir, { recursive: true });
  for (const fixture of Object.values(SYNTHETIC_PDF_FIXTURES)) {
    const jsonPath = path.join(dir, `${fixture.applicationId}.json`);
    fs.writeFileSync(jsonPath, JSON.stringify(fixture, null, 2), 'utf8');

    const pdfLines = fixture.pages.flatMap((p) => p.lines.map((l) => `${l.lineNumber}: ${l.text}`));
    const pdfBytes = buildMinimalPdfBytes(fixture.syntheticLabel, pdfLines);
    const pdfPath = path.join(dir, fixture.fileName);
    fs.writeFileSync(pdfPath, pdfBytes);
  }
}

export function getSyntheticPdfFixture(applicationId: string): SyntheticPdfFixture | null {
  const fromMemory = SYNTHETIC_PDF_FIXTURES[applicationId];
  if (fromMemory) return fromMemory;
  const jsonPath = path.join(getPdfFixturesDir(), `${applicationId}.json`);
  if (fs.existsSync(jsonPath)) {
    return JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as SyntheticPdfFixture;
  }
  return null;
}
