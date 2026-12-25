// S.B. Shah monthly workbook. Sheets:
//   1. Monthly Summary  - reference layout (Date, Particular, Site, Amount, Paid by, Balance, Signature)
//   2. Daily Totals     - one row per day with opening, receipts, funding, expenses, closing
//   3. Proof Index      - which entries have a file or a note
// Uses the global XLSX (xlsx-js-style) and JSZip loaded by index.html.
(function (root) {
  'use strict';

  const COLUMN_WIDTHS = [14.86, 90.86, 33.71, 20.57, 11.86, 12.43, 14.43];
  const DAILY_WIDTHS = [14.86, 15.5, 14.5, 17.5, 17.5, 15.5, 15.5];
  const PROOF_WIDTHS = [14.86, 12.5, 60, 15.5, 12.5, 40];
  const GREEN = 'FFD9EAD3';
  const BLACK = 'FF000000';

  function dateSerial(isoDate) {
    const parts = String(isoDate || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return 0;
    return Math.round((Date.UTC(parts[0], parts[1] - 1, parts[2]) - Date.UTC(1899, 11, 30)) / 86400000);
  }

  function makeStyles() {
    const font = (size, bold) => ({ name: 'Times New Roman', sz: size, bold: Boolean(bold), color: { rgb: BLACK } });
    const thin = { style: 'thin', color: { rgb: BLACK } };
    const box = { top: thin, bottom: thin, left: thin, right: thin };
    return {
      header: { font: font(11, true), fill: { patternType: 'solid', fgColor: { rgb: GREEN } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: box },
      text: { font: font(11), alignment: { horizontal: 'left', vertical: 'center', wrapText: true }, border: box },
      center: { font: font(11), alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: box },
      number: { font: font(11), alignment: { horizontal: 'right', vertical: 'center' }, border: box, numFmt: '#,##0.00' },
      date: { font: font(11), alignment: { horizontal: 'center', vertical: 'center' }, border: box, numFmt: 'dd-mmm-yyyy' },
      boldText: { font: font(11, true), fill: { patternType: 'solid', fgColor: { rgb: GREEN } }, alignment: { horizontal: 'left', vertical: 'center' }, border: box },
      boldCenter: { font: font(11, true), fill: { patternType: 'solid', fgColor: { rgb: GREEN } }, alignment: { horizontal: 'center', vertical: 'center' }, border: box },
      boldNumber: { font: font(11, true), fill: { patternType: 'solid', fgColor: { rgb: GREEN } }, alignment: { horizontal: 'right', vertical: 'center' }, border: box, numFmt: '#,##0.00' }
    };
  }

  function putText(sheet, address, value, style) {
    sheet[address] = { t: 's', v: String(value == null ? '' : value), s: style };
  }

  function putNumber(sheet, address, value, style, formula) {
    const number = Number(value) || 0;
    sheet[address] = formula
      ? { t: 'n', v: number, f: formula.replace(/^=/, ''), s: style }
      : { t: 'n', v: number, s: style };
  }

  function putDate(sheet, address, isoDate, style) {
    sheet[address] = { t: 'n', v: dateSerial(isoDate), z: 'dd-mmm-yyyy', s: style };
  }

  function buildSummarySheet(payload, styles) {
    const rows = payload.rows || [];
    const totals = payload.totals || {};
    const sheet = {};
    const headers = ['Date', 'Particular / Name', 'Site/Location', 'Paid Amount (Rs.)', 'Paid by', 'Balance', 'Signature'];
    headers.forEach((label, index) => putText(sheet, `${String.fromCharCode(65 + index)}1`, label, styles.header));
    rows.forEach((row, index) => {
      const line = index + 2;
      putDate(sheet, `A${line}`, row.date, styles.date);
      putText(sheet, `B${line}`, row.particular, styles.text);
      putText(sheet, `C${line}`, row.site, styles.center);
      putNumber(sheet, `D${line}`, row.amount, styles.number);
      putText(sheet, `E${line}`, row.paid_by, styles.center);
      putNumber(sheet, `F${line}`, row.balance, styles.number);
      putText(sheet, `G${line}`, '', styles.center);
    });
    const totalRow = rows.length + 2;
    putText(sheet, `A${totalRow}`, '', styles.boldCenter);
    putText(sheet, `B${totalRow}`, 'TOTAL', styles.boldText);
    putText(sheet, `C${totalRow}`, '', styles.boldCenter);
    putNumber(sheet, `D${totalRow}`, totals.expenses, styles.boldNumber, `SUM(D2:D${totalRow - 1})`);
    putText(sheet, `E${totalRow}`, '', styles.boldCenter);
    putNumber(sheet, `F${totalRow}`, totals.closing, styles.boldNumber);
    putText(sheet, `G${totalRow}`, '', styles.boldCenter);
    sheet['!ref'] = `A1:G${totalRow}`;
    sheet['!cols'] = COLUMN_WIDTHS.map((wch) => ({ wch }));
    sheet['!rows'] = [{ hpt: 30 }, ...rows.map(() => ({ hpt: 18.75 })), { hpt: 18.75 }];
    return { sheet, totalRow };
  }

  function buildDailySheet(payload, styles) {
    const scroll = payload.dayTotals || [];
    const sheet = {};
    const headers = ['Date', 'Opening', 'Receipts', 'Paid by SB Shah', 'Total available', 'Expenses', 'Closing'];
    headers.forEach((label, index) => putText(sheet, `${String.fromCharCode(65 + index)}1`, label, styles.header));
    scroll.forEach((day, index) => {
      const line = index + 2;
      putDate(sheet, `A${line}`, day.date, styles.date);
      putNumber(sheet, `B${line}`, day.opening, styles.number);
      putNumber(sheet, `C${line}`, day.receipts, styles.number);
      putNumber(sheet, `D${line}`, day.funding, styles.number);
      putNumber(sheet, `E${line}`, day.available, styles.number);
      putNumber(sheet, `F${line}`, day.expenses, styles.number);
      putNumber(sheet, `G${line}`, day.closing, styles.number);
    });
    const totalRow = scroll.length + 2;
    putText(sheet, `A${totalRow}`, '', styles.boldCenter);
    putText(sheet, `B${totalRow}`, 'TOTAL', styles.boldText);
    const totals = payload.totals || {};
    putNumber(sheet, `C${totalRow}`, totals.receipts, styles.boldNumber, `SUM(C2:C${totalRow - 1})`);
    putNumber(sheet, `D${totalRow}`, totals.funding, styles.boldNumber, `SUM(D2:D${totalRow - 1})`);
    putNumber(sheet, `E${totalRow}`, '', styles.boldNumber);
    putNumber(sheet, `F${totalRow}`, totals.expenses, styles.boldNumber, `SUM(F2:F${totalRow - 1})`);
    putNumber(sheet, `G${totalRow}`, totals.closing, styles.boldNumber);
    sheet['!ref'] = `A1:G${totalRow}`;
    sheet['!cols'] = DAILY_WIDTHS.map((wch) => ({ wch }));
    sheet['!rows'] = [{ hpt: 30 }, ...scroll.map(() => ({ hpt: 18.75 })), { hpt: 18.75 }];
    return { sheet, totalRow };
  }

  function buildProofSheet(payload, styles) {
    const rows = payload.proofRows || [];
    const sheet = {};
    const headers = ['Date', 'Entry type', 'Particular', 'Amount', 'Proof', 'Note / file'];
    headers.forEach((label, index) => putText(sheet, `${String.fromCharCode(65 + index)}1`, label, styles.header));
    rows.forEach((row, index) => {
      const line = index + 2;
      putDate(sheet, `A${line}`, row.date, styles.date);
      putText(sheet, `B${line}`, row.type, styles.center);
      putText(sheet, `C${line}`, row.particular, styles.text);
      putNumber(sheet, `D${line}`, row.amount, styles.number);
      putText(sheet, `E${line}`, row.proof, styles.center);
      putText(sheet, `F${line}`, row.detail, styles.text);
    });
    const lastRow = Math.max(2, rows.length + 1);
    sheet['!ref'] = `A1:F${lastRow}`;
    sheet['!cols'] = PROOF_WIDTHS.map((wch) => ({ wch }));
    sheet['!rows'] = [{ hpt: 30 }, ...rows.map(() => ({ hpt: 18.75 }))];
    return { sheet, totalRow: lastRow };
  }

  function freezeAndFilter(sheetXml, autoFilterRef, landscape) {
    let xml = sheetXml;
    if (/<sheetView\b[^>]*\/>/.test(xml)) {
      xml = xml.replace(/<sheetView\b([^>]*)\/>/, '<sheetView$1><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" sqref="A2"/></sheetView>');
    } else if (/<sheetView\b[^>]*>/.test(xml)) {
      xml = xml.replace('</sheetView>', '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" sqref="A2"/></sheetView>');
    }
    if (autoFilterRef && autoFilterRef !== 'A1:F1') {
      xml = xml.replace('</sheetData>', `</sheetData><autoFilter ref="${autoFilterRef}"/>`);
    }
    if (!/<pageSetup\b/.test(xml)) {
      const pageSetup = `<pageSetup paperSize="9" ${landscape ? 'orientation="landscape"' : 'orientation="portrait"'}/>`;
      // OOXML order: autoFilter, pageMargins, pageSetup, then ignoredErrors.
      if (/<ignoredErrors\b/.test(xml)) xml = xml.replace(/<ignoredErrors\b/, `${pageSetup}<ignoredErrors`);
      else xml = xml.replace('</worksheet>', `${pageSetup}</worksheet>`);
    }
    return xml;
  }

  async function buildWorkbook(payload) {
    if (typeof XLSX === 'undefined') {
      throw new Error('The spreadsheet library could not be loaded. Check your internet connection.');
    }
    const styles = makeStyles();
    const summary = buildSummarySheet(payload, styles);
    const daily = buildDailySheet(payload, styles);
    const proof = buildProofSheet(payload, styles);

    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, summary.sheet, 'Monthly Summary');
    XLSX.utils.book_append_sheet(book, daily.sheet, 'Daily Totals');
    XLSX.utils.book_append_sheet(book, proof.sheet, 'Proof Index');

    const buffer = XLSX.write(book, { bookType: 'xlsx', type: 'array' });

    if (typeof JSZip === 'undefined') return buffer;
    const zip = await JSZip.loadAsync(buffer);
    const patches = [
      { path: 'xl/worksheets/sheet1.xml', ref: summary.sheet['!ref'], landscape: true },
      { path: 'xl/worksheets/sheet2.xml', ref: daily.sheet['!ref'], landscape: true },
      { path: 'xl/worksheets/sheet3.xml', ref: proof.sheet['!ref'], landscape: true }
    ];
    for (const patch of patches) {
      const file = zip.file(patch.path);
      if (!file) continue;
      const xml = await file.async('string');
      zip.file(patch.path, freezeAndFilter(xml, patch.ref, patch.landscape));
    }
    let workbookXml = await zip.file('xl/workbook.xml').async('string');
    const printAreas = [
      `<definedName name="_xlnm.Print_Area" localSheetId="0">'Monthly Summary'!$A$1:$G$${summary.totalRow}</definedName>`,
      `<definedName name="_xlnm.Print_Area" localSheetId="1">'Daily Totals'!$A$1:$G$${daily.totalRow}</definedName>`
    ].join('');
    if (/<definedNames\b/.test(workbookXml)) {
      workbookXml = workbookXml.replace('</definedNames>', `${printAreas}</definedNames>`);
    } else {
      workbookXml = workbookXml.replace('</sheets>', `</sheets><definedNames>${printAreas}</definedNames>`);
    }
    zip.file('xl/workbook.xml', workbookXml);
    return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
  }

  root.SBMonthExport = { buildWorkbook, dateSerial };
})(typeof globalThis !== 'undefined' ? globalThis : this);
