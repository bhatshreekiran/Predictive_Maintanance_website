import { Info, Settings } from 'lucide-react';
import type { ScoreConfig } from '../../data/types';

interface ParametersPanelProps {
  config: ScoreConfig | null;
}

export function ParametersPanel({ config }: ParametersPanelProps) {
  if (!config) {
    return (
      <div className="scores-panel-card">
        <h3>Tuning Parameters</h3>
        <p className="text-secondary">No configuration loaded.</p>
      </div>
    );
  }

  return (
    <div className="scores-panel-card">
      <div className="panel-title-row">
        <div className="panel-title-group">
          <Settings size={18} className="text-accent" aria-hidden="true" />
          <h3>Tuning Parameters (score_config)</h3>
        </div>
      </div>

      <div className="db-sync-notice" role="note">
        <Info size={16} className="text-accent" aria-hidden="true" />
        <span>
          Change parameters in the database (<code>public.score_config</code> table), not in the website.
          All values below are currently active for machine <strong>{config.machine_id}</strong>.
        </span>
      </div>

      <div className="config-grid">
        <div className="config-group">
          <h4>Exponential & Z-Score Bounds</h4>
          <dl className="config-dl">
            <dt>Exponential decay (k_exp)</dt>
            <dd>{config.k_exp}</dd>
            <dt>Z-score full score (z_full)</dt>
            <dd>{config.z_full} σ</dd>
            <dt>Z-score zero score (z_zero)</dt>
            <dd>{config.z_zero} σ</dd>
          </dl>
        </div>

        <div className="config-group">
          <h4>Multi-Factor Weights</h4>
          <dl className="config-dl">
            <dt>Vibration level (w_level)</dt>
            <dd>{config.w_level} ({Math.round(config.w_level * 100)}%)</dd>
            <dt>7-Day trend (w_trend)</dt>
            <dd>{config.w_trend} ({Math.round(config.w_trend * 100)}%)</dd>
            <dt>60-Min stability (w_stab)</dt>
            <dd>{config.w_stab} ({Math.round(config.w_stab * 100)}%)</dd>
          </dl>
        </div>

        <div className="config-group">
          <h4>Trend & Stability Targets</h4>
          <dl className="config-dl">
            <dt>Trend days good (trend_days_good)</dt>
            <dd>{config.trend_days_good} days</dd>
            <dt>Trend days bad (trend_days_bad)</dt>
            <dd>{config.trend_days_bad} days</dd>
            <dt>Stability ratio OK (stab_ratio_ok)</dt>
            <dd>{config.stab_ratio_ok} × base</dd>
            <dt>Stability ratio Bad (stab_ratio_bad)</dt>
            <dd>{config.stab_ratio_bad} × base</dd>
          </dl>
        </div>

        <div className="config-group">
          <h4>Runtime & ISO 10816 Boundaries</h4>
          <dl className="config-dl">
            <dt>Expected daily run (expected_daily_hours)</dt>
            <dd>{config.expected_daily_hours} h/day</dd>
            <dt>Max daily run (max_daily_hours)</dt>
            <dd>{config.max_daily_hours} h/day</dd>
            <dt>Usage penalty (usage_penalty)</dt>
            <dd>{config.usage_penalty * 100}%</dd>
            <dt>ISO Class I A/B (iso_ab)</dt>
            <dd>{config.iso_ab} mm/s</dd>
            <dt>ISO Class I B/C (iso_bc)</dt>
            <dd>{config.iso_bc} mm/s</dd>
            <dt>ISO Class I C/D (iso_cd)</dt>
            <dd>{config.iso_cd} mm/s</dd>
          </dl>
        </div>
      </div>
    </div>
  );
}

