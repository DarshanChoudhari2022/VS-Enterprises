// Zero-dependency PDF 1.4 table generator for attendance & salary reports

function pdfEscape(text) {
  return String(text ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function buildPdfBytes(title, subtitle, headers, rows) {
  const pageWidth = 595;
  const pageHeight = 842;
  const margin = 36;
  const lineHeight = 15;
  const maxLinesPerPage = 44;

  const colCount = headers.length;
  const colWidth = Math.floor((pageWidth - margin * 2) / colCount);
  const maxChars = Math.max(8, Math.floor(colWidth / 5.2));

  const formatRow = (cells) =>
    cells.map((c) => String(c ?? '').slice(0, maxChars).padEnd(maxChars, ' ')).join('  ');

  const lines = [
    title,
    subtitle,
    '-'.repeat(Math.min(95, colCount * (maxChars + 2))),
    formatRow(headers),
    '-'.repeat(Math.min(95, colCount * (maxChars + 2))),
    ...rows.map(formatRow),
  ];

  const pages = [];
  for (let i = 0; i < lines.length; i += maxLinesPerPage) {
    pages.push(lines.slice(i, i + maxLinesPerPage));
  }
  if (!pages.length) pages.push([title]);

  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  const fontObj = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>');
  const boldFontObj = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>');

  const pageRefs = [];
  for (const pageLines of pages) {
    const streamCmds = ['BT', `/F2 11 Tf`, `${margin} ${pageHeight - margin} Td`];
    pageLines.forEach((line, idx) => {
      if (idx === 1) streamCmds.push('/F1 9 Tf');
      if (idx === 3) streamCmds.push('/F2 9 Tf');
      if (idx === 5) streamCmds.push('/F1 8.5 Tf');
      streamCmds.push(`(${pdfEscape(line)}) Tj`);
      streamCmds.push(`0 -${lineHeight} Td`);
    });
    streamCmds.push('ET');
    const stream = streamCmds.join('\n');
    const contentObj = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageObj = addObj(
      `<< /Type /Page /Parent PAGES_REF /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontObj} 0 R /F2 ${boldFontObj} 0 R >> >> /Contents ${contentObj} 0 R >>`,
    );
    pageRefs.push(pageObj);
  }

  const pagesObj = addObj(`<< /Type /Pages /Kids [${pageRefs.map((p) => `${p} 0 R`).join(' ')}] /Count ${pageRefs.length} >>`);
  const catalogObj = addObj(`<< /Type /Catalog /Pages ${pagesObj} 0 R >>`);

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    const body = objects[i].replace('PAGES_REF', `${pagesObj} 0 R`);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogObj} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new Blob([pdf], { type: 'application/pdf' });
}

export function downloadTablePdf(filename, title, subtitle, headers, rows) {
  const blob = buildPdfBytes(title, subtitle, headers, rows);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.pdf') ? filename : filename + '.pdf';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
