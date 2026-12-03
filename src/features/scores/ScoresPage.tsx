import { AlertCircle, Download, FlaskConical, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { SHOW_SCORE_LAB } from '../../config/appConfig';
import { getRepository } from '../../data';
import type { Alert, MachineStatus, ScoreConfig, ScoreInputs, ScoreRange, ScoreRow, ScoreSeriesPoint } from '../../data/types';
import { useSelectedMachine } from '../../state/SelectedMachineContext';
import { AgreementIndicator } from './AgreementIndicator';
import { AnnotationsPanel } from './AnnotationsPanel';
import { InputsPanel } from './InputsPanel';
import { ParametersPanel } from './ParametersPanel';
import { ScoreChart } from './ScoreChart';
import { loadAnnotations, type ScoreAnnotation } from './scoreAnnotations';
import { downloadScoreExcelWorkbook } from './scoreExportFormatter';
import { ScoresTable } from './ScoresTable';

export function ScoresPage() {
  if (!SHOW_SCORE_LAB) {
    return <Navigate to="/" replace />;
  }

  const { selectedMachineId } = useSelectedMachine();
  const repo = getRepository();

  const [range, setRange] = useState<ScoreRange>('7d');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [scores, setScores] = useState<ScoreRow[]>([]);
  const [inputs, setInputs] = useState<ScoreInputs | null>(null);
  const [config, setConfig] = useState<ScoreConfig | null>(null);
  const [series, setSeries] = useState<ScoreSeriesPoint[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [annotations, setAnnotations] = useState<ScoreAnnotation[]>([]);
  const [machineStatus, setMachineStatus] = useState<MachineStatus | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const loadData = useCallback(async () => {
    if (!selectedMachineId) return;
    setLoading(true);
    setError(null);

    try {
      const [scoresData, inputsData, configData, seriesData, alertsData, statusData] =
        await Promise.all([
          repo.getScores(selectedMachineId),
          repo.getScoreInputs(selectedMachineId),
          repo.getScoreConfig(selectedMachineId),
          repo.getScoreSeries(selectedMachineId, range),
          repo.getAlerts(selectedMachineId, range === '30d' ? '7d' : range),
          repo.getMachineStatus(selectedMachineId),
        ]);

      setScores(scoresData);
      setInputs(inputsData);
      setConfig(configData);
      setSeries(seriesData);
      setAlerts(alertsData);
      setAnnotations(loadAnnotations(selectedMachineId));
      setMachineStatus(statusData);
    } catch (err: any) {
      console.error('Failed to load score lab data:', err);
      setError(err?.message || 'Failed to load score methods comparison data.');
    } finally {
      setLoading(false);
    }
  }, [repo, selectedMachineId, range]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleExport = async () => {
    if (!selectedMachineId) return;
    setIsExporting(true);
    try {
      await downloadScoreExcelWorkbook({
        machineId: selectedMachineId,
        range,
        series,
        inputs,
        config,
        alerts,
        annotations,
      });
    } catch (err) {
      console.error('Failed to export score comparison workbook:', err);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="page-container scores-page">
      {/* Header Banner */}
      <div className="scores-header-banner">
        <div className="banner-left">
          <div className="banner-icon-box">
            <FlaskConical size={24} className="text-accent" aria-hidden="true" />
          </div>
          <div>
            <h1 className="banner-title">Health Score Comparison Lab</h1>
            <p className="banner-subtitle">
              Score comparison: for evaluating methods. The dashboard uses the method selected in config.
            </p>
          </div>
        </div>

        <div className="banner-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void loadData()}
            disabled={loading}
            title="Refresh current scores and telemetry"
          >
            <RefreshCw size={15} className={loading ? 'spin' : ''} aria-hidden="true" />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            className="btn-primary"
            onClick={() => void handleExport()}
            disabled={loading || isExporting || series.length === 0}
            title="Export all methods, inputs, alerts, and annotations to Excel"
          >
            <Download size={15} aria-hidden="true" />
            <span>{isExporting ? 'Exporting...' : 'Export Excel (.xlsx)'}</span>
          </button>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="error-alert-banner" role="alert">
          <div className="error-alert-content">
            <AlertCircle size={20} className="text-red" aria-hidden="true" />
            <div>
              <strong>Error loading score data</strong>
              <p>{error}</p>
            </div>
          </div>
          <button type="button" className="btn-secondary sm" onClick={() => void loadData()}>
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !error && (
        <div className="scores-loading-skeleton" aria-busy="true">
          <div className="skeleton-bar" style={{ height: '70px' }} />
          <div className="skeleton-bar" style={{ height: '360px' }} />
          <div className="skeleton-bar" style={{ height: '420px' }} />
        </div>
      )}

      {/* Main Content */}
      {!loading && !error && (
        <div className="scores-content-stack">
          {/* Agreement Indicator */}
          <AgreementIndicator scores={scores} />

          {/* Current Scores Table */}
          <section aria-labelledby="current-scores-heading">
            <h2 id="current-scores-heading" className="section-title">
              Current Evaluation Methods
            </h2>
            <ScoresTable scores={scores} inputs={inputs} />
          </section>

          {/* Comparison Trend Chart */}
          <section aria-labelledby="chart-comparison-heading">
            <h2 id="chart-comparison-heading" className="section-title">
              Historical Trajectory Comparison
            </h2>
            <ScoreChart
              series={series}
              range={range}
              onRangeChange={setRange}
              alerts={alerts}
              annotations={annotations}
            />
          </section>

          {/* Side by side / 2-column panels: Inputs & Parameters */}
          <div className="scores-panels-grid">
            <InputsPanel inputs={inputs} currentTag={machineStatus?.tag ?? null} />
            <ParametersPanel config={config} />
          </div>

          {/* Annotations Panel */}
          <section aria-labelledby="annotations-heading">
            <h2 id="annotations-heading" className="section-title">
              Evaluation Context & Ground Truth
            </h2>
            <AnnotationsPanel
              machineId={selectedMachineId || 'motor-01'}
              annotations={annotations}
              onAnnotationsChange={setAnnotations}
            />
          </section>
        </div>
      )}
    </div>
  );
}

