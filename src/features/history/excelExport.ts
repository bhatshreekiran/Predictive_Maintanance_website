import ExcelJS from 'exceljs';
import type { FormattedExportPayload } from '../../utils/exportFormatter';

/**
 * Generates an .xlsx buffer via ExcelJS from formatted export payload and triggers download.
 * Sheets: Readings, Alerts, Tag Changes.
 */
export async function downloadExcelWorkbook(payload: FormattedExportPayload): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'cogxar';
  workbook.created = new Date();

  // 1. Readings Sheet
  const readingsSheet = workbook.addWorksheet('Readings');
  readingsSheet.addRow(payload.readingsHeaders);
  readingsSheet.getRow(1).font = { bold: true };
  for (const row of payload.readingsRows) {
    readingsSheet.addRow([
      row.machine,
      row.timestampLocal,
      row.timestampUtc,
      row.vibration,
      row.state,
      row.tagDecimal,
      row.tagBits,
    ]);
  }
  readingsSheet.columns = [
    { width: 14 },
    { width: 22 },
    { width: 26 },
    { width: 18 },
    { width: 12 },
    { width: 16 },
    { width: 14 },
  ];

  // 2. Alerts Sheet
  const alertsSheet = workbook.addWorksheet('Alerts');
  alertsSheet.addRow(payload.alertsHeaders);
  alertsSheet.getRow(1).font = { bold: true };
  for (const row of payload.alertsRows) {
    alertsSheet.addRow([
      row.machine,
      row.timestampLocal,
      row.timestampUtc,
      row.severity,
      row.reason,
      row.value,
    ]);
  }
  alertsSheet.columns = [
    { width: 14 },
    { width: 22 },
    { width: 26 },
    { width: 12 },
    { width: 34 },
    { width: 16 },
  ];

  // 3. Tag Changes Sheet
  const tagChangesSheet = workbook.addWorksheet('Tag Changes');
  tagChangesSheet.addRow(payload.tagChangesHeaders);
  tagChangesSheet.getRow(1).font = { bold: true };
  for (const row of payload.tagChangesRows) {
    tagChangesSheet.addRow([
      row.machine,
      row.timestampLocal,
      row.timestampUtc,
      row.fromTag,
      row.fromBits,
      row.fromLabel,
      row.toTag,
      row.toBits,
      row.toLabel,
    ]);
  }
  tagChangesSheet.columns = [
    { width: 14 },
    { width: 22 },
    { width: 26 },
    { width: 18 },
    { width: 16 },
    { width: 18 },
    { width: 18 },
    { width: 16 },
    { width: 18 },
  ];

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = payload.fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
