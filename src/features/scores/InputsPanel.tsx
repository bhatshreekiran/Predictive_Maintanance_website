import { Activity, Binary, Clock, Gauge, TrendingUp } from 'lucide-react';
import { APP_CONFIG } from '../../config/appConfig';
import { toBits } from '../../config/tagLabels';
import type { ScoreInputs } from '../../data/types';

interface InputsPanelProps {
  inputs: ScoreInputs | null;
  currentTag?: {
    value: number;
    ts: string;
    is_last_known: boolean;
  } | null;
}

export function InputsPanel({ inputs, currentTag }: InputsPanelProps) {
  if (!inputs) {
    return (
      <div className="scores-panel-card">
        <h3>Current Calculation Inputs</h3>
        <p className="text-secondary">No input telemetry available.</p>
      </div>
    );
  }

  const {
    v,
    b,
    sd,
    w,
    a,
    slope_per_day,
    cv_now,
    cv_base,
    avg_daily_h,
    is_last_known,
    is_running,
  } = inputs;

  const unit = APP_CONFIG.VIB_UNIT;

  return (
    <div className="scores-panel-card">
      <div className="panel-title-row">
        <div className="panel-title-group">
          <Activity size={18} className="text-accent" aria-hidden="true" />
          <h3>Current Calculation Inputs</h3>
        </div>
        <div className="panel-status-pills">
          <span className={`status-pill ${is_running ? 'running' : 'stopped'}`}>
            {is_running ? 'Motor Running' : 'Motor Stopped'}
          </span>
          {is_last_known && (
            <span className="status-pill warning">Last Known Sample</span>
          )}
        </div>
      </div>

      <div className="inputs-grid">
        <div className="input-metric-tile highlight">
          <div className="metric-header">
            <span className="metric-label">Representative Vibration (v)</span>
            <Gauge size={14} className="text-accent" aria-hidden="true" />
          </div>
          <div className="metric-value-row">
            <span className="metric-value">
              {v !== null ? v.toFixed(3) : 'None'}
            </span>
            <span className="metric-unit">{unit}</span>
          </div>
          <span className="metric-subtext">5-min running median (or 24h fallback)</span>
        </div>

        <div className="input-metric-tile">
          <div className="metric-header">
            <span className="metric-label">Effective Baseline (b)</span>
          </div>
          <div className="metric-value-row">
            <span className="metric-value">{b.toFixed(3)}</span>
            <span className="metric-unit">{unit}</span>
          </div>
          <span className="metric-subtext">min(baseline, 0.8 × warn)</span>
        </div>

        <div className="input-metric-tile">
          <div className="metric-header">
            <span className="metric-label">Baseline Std Dev (sd)</span>
          </div>
          <div className="metric-value-row">
            <span className="metric-value">{sd.toFixed(3)}</span>
            <span className="metric-unit">{unit}</span>
          </div>
          <span className="metric-subtext">Baseline dispersion (≥ 0.01)</span>
        </div>

        <div className="input-metric-tile">
          <div className="metric-header">
            <span className="metric-label">Warning Limit (w)</span>
          </div>
          <div className="metric-value-row">
            <span className="metric-value">{w.toFixed(2)}</span>
            <span className="metric-unit">{unit}</span>
          </div>
          <span className="metric-subtext">Amber zone threshold</span>
        </div>

        <div className="input-metric-tile">
          <div className="metric-header">
            <span className="metric-label">Alarm Limit (a)</span>
          </div>
          <div className="metric-value-row">
            <span className="metric-value">{a.toFixed(2)}</span>
            <span className="metric-unit">{unit}</span>
          </div>
          <span className="metric-subtext">Red zone threshold</span>
        </div>

        <div className="input-metric-tile">
          <div className="metric-header">
            <span className="metric-label">7-Day Trend Slope</span>
            <TrendingUp size={14} className="text-secondary" aria-hidden="true" />
          </div>
          <div className="metric-value-row">
            <span className="metric-value">
              {slope_per_day !== null ? slope_per_day.toFixed(4) : 'N/A'}
            </span>
            <span className="metric-unit">{slope_per_day !== null ? `${unit}/day` : ''}</span>
          </div>
          <span className="metric-subtext">Linear regression on daily medians (≥ 3 days)</span>
        </div>

        <div className="input-metric-tile">
          <div className="metric-header">
            <span className="metric-label">Current Stability (CV now)</span>
          </div>
          <div className="metric-value-row">
            <span className="metric-value">
              {cv_now !== null ? cv_now.toFixed(4) : 'N/A'}
            </span>
          </div>
          <span className="metric-subtext">stddev / avg in last 60m (≥ 30 samples)</span>
        </div>

        <div className="input-metric-tile">
          <div className="metric-header">
            <span className="metric-label">Baseline Stability (CV base)</span>
          </div>
          <div className="metric-value-row">
            <span className="metric-value">{cv_base.toFixed(4)}</span>
          </div>
          <span className="metric-subtext">sd / b ratio</span>
        </div>

        <div className="input-metric-tile">
          <div className="metric-header">
            <span className="metric-label">Avg Daily Running Hours</span>
            <Clock size={14} className="text-secondary" aria-hidden="true" />
          </div>
          <div className="metric-value-row">
            <span className="metric-value">
              {avg_daily_h !== null ? avg_daily_h.toFixed(1) : 'N/A'}
            </span>
            <span className="metric-unit">h/day</span>
          </div>
          <span className="metric-subtext">Past 7 days (days with &gt; 1h run)</span>
        </div>

        <div className="input-metric-tile">
          <div className="metric-header">
            <span className="metric-label">Physical AI Tag (Context Only)</span>
            <Binary size={14} className="text-secondary" aria-hidden="true" />
          </div>
          <div className="metric-value-row">
            <span className="metric-value font-mono">
              {currentTag ? `Tag ${currentTag.value} (${toBits(currentTag.value)})` : 'None'}
            </span>
          </div>
          <span className="metric-subtext">Hardware tag (never used in score formulas)</span>
        </div>
      </div>
    </div>
  );
}

