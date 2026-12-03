import ExcelJS from 'exceljs';
import { APP_CONFIG } from '../../config/appConfig';
import type { Alert, ScoreConfig, ScoreInputs, ScoreRange, ScoreSeriesPoint } from '../../data/types';
import { formatLocalDateTime } from '../../utils/time';
import type { ScoreAnnotation } from './scoreAnnotations';

export interface ScoreExportDataParams {
  machineId: string;
  range: ScoreRange;
  series: ScoreSeriesPoint[];
  inputs: ScoreInputs | null;
  config: ScoreConfig | null;
  alerts: Alert[];
  annotations: ScoreAnnotation[];
  nowDate?: Date;
}

export interface FormattedScoreExportPayload {
  filename: string;
  scoresHeaders: string[];
  scoresRows: (string | number | null)[][];
  inputsAndParamsHeaders: string[];
  inputsAndParamsRows: (string | number | null)[][];
  alertsHeaders: string[];
  alertsRows: (string | number | null)[][];
  annotationsHeaders: string[];
  annotationsRows: (string | number | null)[][];
}

export function generateScoreExportFilename(
  machineId: string,
  range: ScoreRange,
  now: Date = new Date(),
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = now.getFullYear();
  const MM = pad(now.getMonth() + 1);
  const dd = pad(now.getDate());
  const HH = pad(now.getHours());
  const mm = pad(now.getMinutes());
  return `cogxar_scores_${machineId}_${range}_${yyyy}${MM}${dd}_${HH}${mm}.xlsx`;
}

/**
 * Pure function preparing tabular data for the 4 Excel sheets.
 */
export function formatScoreExportData(
  params: ScoreExportDataParams,
): FormattedScoreExportPayload {
  const {
    machineId,
    range,
    series,
    inputs,
    config,
    alerts,
    annotations,
    nowDate = new Date(),
  } = params;

  const filename = generateScoreExportFilename(machineId, range, nowDate);

  // 1. Pivot series by bucket
  const bucketMap = new Map<string, Record<string, number | null>>();
  for (const pt of series) {
    let row = bucketMap.get(pt.bucket);
    if (!row) {
      row = {};
      bucketMap.set(pt.bucket, row);
    }
    row[pt.method] = pt.score;
  }

  const sortedBuckets = Array.from(bucketMap.keys()).sort(
    (a, b) => new Date(a).getTime() - new Date(b).getTime(),
  );

  const scoresHeaders = [
    'Timestamp (Local)',
    'Timestamp (UTC)',
    `Vibration (${APP_CONFIG.VIB_UNIT})`,
    'Anchored Zone',
    'Original Linear',
    'Exponential Decay',
    'Z-Score',
    'Weighted Multi-Factor',
    'Runtime Adjusted',
  ];

  const scoresRows = sortedBuckets.map((bucketIso) => {
    const data = bucketMap.get(bucketIso) || {};
    return [
      formatLocalDateTime(bucketIso),
      new Date(bucketIso).toISOString().replace('T', ' ').substring(0, 19),
      data.vibration !== undefined ? data.vibration : null,
      data.anchored_zone !== undefined ? data.anchored_zone : null,
      data.original_linear !== undefined ? data.original_linear : null,
      data.exponential !== undefined ? data.exponential : null,
      data.zscore !== undefined ? data.zscore : null,
      data.weighted !== undefined ? data.weighted : null,
      data.runtime_adjusted !== undefined ? data.runtime_adjusted : null,
    ];
  });

  // 2. Inputs & Parameters sheet
  const inputsAndParamsHeaders = ['Category', 'Parameter / Input', 'Value', 'Unit', 'Notes'];
  const inputsAndParamsRows: (string | number | null)[][] = [];

  if (inputs) {
    inputsAndParamsRows.push(
      ['Inputs', 'Representative Vibration (v)', inputs.v, APP_CONFIG.VIB_UNIT, inputs.is_last_known ? 'Last known' : 'Current 5m median'],
      ['Inputs', 'Effective Baseline (b)', inputs.b, APP_CONFIG.VIB_UNIT, 'min(baseline, 0.8 * warn)'],
      ['Inputs', 'Baseline Std Dev (sd)', inputs.sd, APP_CONFIG.VIB_UNIT, 'greatest(baseline_std, 0.01)'],
      ['Inputs', 'Warning Limit (w)', inputs.w, APP_CONFIG.VIB_UNIT, 'Amber zone limit'],
      ['Inputs', 'Alarm Limit (a)', inputs.a, APP_CONFIG.VIB_UNIT, 'Red zone limit'],
      ['Inputs', '7-Day Trend Slope', inputs.slope_per_day, `${APP_CONFIG.VIB_UNIT}/day`, 'Linear regression on daily medians'],
      ['Inputs', 'Current Stability (CV now)', inputs.cv_now, 'ratio', 'stddev/avg in last 60m'],
      ['Inputs', 'Baseline Stability (CV base)', inputs.cv_base, 'ratio', 'sd / b'],
      ['Inputs', 'Avg Daily Running Hours', inputs.avg_daily_h, 'hours/day', 'Past 7 days (> 1h run)'],
      ['Inputs', 'Motor Running State', inputs.is_running ? 'Running' : 'Stopped', '', 'Operational state'],
    );
  }

  if (config) {
    inputsAndParamsRows.push(
      ['Parameters', 'k_exp', config.k_exp, '', 'Exponential decay constant'],
      ['Parameters', 'z_full', config.z_full, 'sigma', 'Z-score threshold for score = 100'],
      ['Parameters', 'z_zero', config.z_zero, 'sigma', 'Z-score threshold for score = 0'],
      ['Parameters', 'w_level', config.w_level, 'weight', 'Weight for vibration level component'],
      ['Parameters', 'w_trend', config.w_trend, 'weight', 'Weight for 7-day trend component'],
      ['Parameters', 'w_stab', config.w_stab, 'weight', 'Weight for 60-min stability component'],
      ['Parameters', 'trend_days_good', config.trend_days_good, 'days', 'Days to warn for score = 100'],
      ['Parameters', 'trend_days_bad', config.trend_days_bad, 'days', 'Days to warn for score = 0'],
      ['Parameters', 'stab_ratio_ok', config.stab_ratio_ok, 'ratio', 'CV ratio for score = 100'],
      ['Parameters', 'stab_ratio_bad', config.stab_ratio_bad, 'ratio', 'CV ratio for score = 0'],
      ['Parameters', 'expected_daily_hours', config.expected_daily_hours, 'hours', 'Expected daily operation shift'],
      ['Parameters', 'max_daily_hours', config.max_daily_hours, 'hours', 'Max daily operation threshold'],
      ['Parameters', 'usage_penalty', config.usage_penalty, 'fraction', 'Penalty for excess operating hours'],
      ['Parameters', 'iso_ab', config.iso_ab, APP_CONFIG.VIB_UNIT, 'ISO 10816 Class I A/B boundary'],
      ['Parameters', 'iso_bc', config.iso_bc, APP_CONFIG.VIB_UNIT, 'ISO 10816 Class I B/C boundary'],
      ['Parameters', 'iso_cd', config.iso_cd, APP_CONFIG.VIB_UNIT, 'ISO 10816 Class I C/D boundary'],
    );
  }

  // 3. Alerts sheet
  const alertsHeaders = [
    'Timestamp (Local)',
    'Timestamp (UTC)',
    'Severity',
    'Reason',
    `Value (${APP_CONFIG.VIB_UNIT})`,
  ];
  const alertsRows = alerts.map((a) => [
    formatLocalDateTime(a.ts),
    new Date(a.ts).toISOString().replace('T', ' ').substring(0, 19),
    a.severity,
    a.reason,
    a.value,
  ]);

  // 4. Annotations sheet
  const annotationsHeaders = [
    'Category',
    'Label',
    'Start Time (Local)',
    'End Time (Local)',
    'Start Time (UTC)',
    'End Time (UTC)',
    'Notes',
  ];
  const annotationsRows = annotations.map((ann) => [
    ann.type,
    ann.label,
    formatLocalDateTime(ann.startIso),
    formatLocalDateTime(ann.endIso),
    new Date(ann.startIso).toISOString().replace('T', ' ').substring(0, 19),
    new Date(ann.endIso).toISOString().replace('T', ' ').substring(0, 19),
    ann.note || '',
  ]);

  return {
    filename,
    scoresHeaders,
    scoresRows,
    inputsAndParamsHeaders,
    inputsAndParamsRows,
    alertsHeaders,
    alertsRows,
    annotationsHeaders,
    annotationsRows,
  };
}

/**
 * Creates ExcelJS workbook from formatted data and initiates browser file download.
 */
export async function downloadScoreExcelWorkbook(
  params: ScoreExportDataParams,
): Promise<void> {
  const payload = formatScoreExportData(params);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = APP_CONFIG.APP_NAME;
  workbook.created = new Date();

  // 1. Scores sheet
  const scoresSheet = workbook.addWorksheet('Scores');
  scoresSheet.addRow(payload.scoresHeaders);
  scoresSheet.getRow(1).font = { bold: true };
  payload.scoresRows.forEach((r) => scoresSheet.addRow(r));
  scoresSheet.columns = [
    { width: 22 },
    { width: 24 },
    { width: 18 },
    { width: 16 },
    { width: 16 },
    { width: 18 },
    { width: 14 },
    { width: 22 },
    { width: 18 },
  ];

  // 2. Inputs & Parameters sheet
  const paramsSheet = workbook.addWorksheet('Inputs & Parameters');
  paramsSheet.addRow(payload.inputsAndParamsHeaders);
  paramsSheet.getRow(1).font = { bold: true };
  payload.inputsAndParamsRows.forEach((r) => paramsSheet.addRow(r));
  paramsSheet.columns = [
    { width: 14 },
    { width: 30 },
    { width: 14 },
    { width: 12 },
    { width: 36 },
  ];

  // 3. Alerts sheet
  const alertsSheet = workbook.addWorksheet('Alerts');
  alertsSheet.addRow(payload.alertsHeaders);
  alertsSheet.getRow(1).font = { bold: true };
  payload.alertsRows.forEach((r) => alertsSheet.addRow(r));
  alertsSheet.columns = [
    { width: 22 },
    { width: 24 },
    { width: 14 },
    { width: 34 },
    { width: 16 },
  ];

  // 4. Annotations sheet
  const annSheet = workbook.addWorksheet('Annotations');
  annSheet.addRow(payload.annotationsHeaders);
  annSheet.getRow(1).font = { bold: true };
  payload.annotationsRows.forEach((r) => annSheet.addRow(r));
  annSheet.columns = [
    { width: 18 },
    { width: 26 },
    { width: 22 },
    { width: 22 },
    { width: 24 },
    { width: 24 },
    { width: 30 },
  ];

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = payload.filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
