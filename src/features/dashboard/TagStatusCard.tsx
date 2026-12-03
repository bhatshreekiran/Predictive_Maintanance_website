import {
  AlertOctagon,
  AlertTriangle,
  Binary,
  CheckCircle2,
  Clock,
  HelpCircle,
} from 'lucide-react';
import {
  isValidTag,
  labelFor,
  severityFor,
  tagMetaFor,
  toBitArray,
  toBits,
  toHex,
} from '../../config/tagLabels';
import { formatLocalDateTime, formatRelativeAge } from '../../utils/time';

interface TagStatusCardProps {
  tag: {
    value: number;
    ts: string;
    is_last_known: boolean;
  } | null;
  isStoppedOrOffline?: boolean;
}

export function TagStatusCard({ tag, isStoppedOrOffline = false }: TagStatusCardProps) {
  const hasTag = tag !== null && isValidTag(tag.value);
  const tagVal = hasTag ? tag.value : null;
  const bits = toBits(tagVal);
  const hex = toHex(tagVal);
  const hexBare = hex.startsWith('0x') ? hex.slice(2) : hex;
  const label = labelFor(tagVal);
  const severity = severityFor(tagVal);
  const meta = tagMetaFor(tagVal);
  const bitArray = toBitArray(tagVal);

  const secondsAgo = tag ? Math.max(0, Math.round((Date.now() - new Date(tag.ts).getTime()) / 1000)) : null;

  const accessibleDesc = hasTag
    ? `Tag ${bits}, decimal ${tagVal}, hex ${hexBare}, ${meta.description}`
    : 'No tag data';

  const renderSeverityBadge = () => {
    switch (severity) {
      case 'normal':
        return (
          <span className="state-badge green">
            <CheckCircle2 size={14} aria-hidden="true" />
            <span>Normal</span>
          </span>
        );
      case 'watch':
        return (
          <span className="state-badge amber">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>Watch</span>
          </span>
        );
      case 'critical':
        return (
          <span className="state-badge red">
            <AlertOctagon size={14} aria-hidden="true" />
            <span>Critical</span>
          </span>
        );
      case 'unknown':
      default:
        return (
          <span className="state-badge grey">
            <HelpCircle size={14} aria-hidden="true" />
            <span>Unknown</span>
          </span>
        );
    }
  };

  return (
    <section
      className={`card tag-status-card ${isStoppedOrOffline ? 'dimmed' : ''}`}
      aria-labelledby="tag-card-title"
      aria-label={accessibleDesc}
    >
      <div className="tag-card-header">
        <div className="tag-card-title-group">
          <Binary size={16} className="text-accent" aria-hidden="true" />
          <h2 id="tag-card-title" className="tag-card-title">
            Analog Physical AI Tag
          </h2>
        </div>
        <div className="tag-card-header-pills">
          {tag?.is_last_known && (
            <span className="tag-badge warning" title="Observed prior to shutdown or disconnect">
              Last known tag
            </span>
          )}
          {renderSeverityBadge()}
        </div>
      </div>

      {hasTag ? (
        <div className="tag-card-body">
          {/* 4 Bit indicator boxes: bit 3 to bit 0 */}
          <div className="bit-boxes-row" aria-label={`4-bit binary representation: ${bits}`}>
            {[3, 2, 1, 0].map((bitIdx) => {
              const isSet = bitArray[3 - bitIdx] === 1;
              return (
                <div
                  key={bitIdx}
                  className={`bit-box ${isSet ? 'bit-set' : 'bit-clear'}`}
                  title={`Bit ${bitIdx}: ${isSet ? '1 (High)' : '0 (Low)'}`}
                  aria-label={`Bit ${bitIdx}: ${isSet ? '1' : '0'}`}
                >
                  <span className="bit-val">{isSet ? '1' : '0'}</span>
                  <span className="bit-idx">bit {bitIdx}</span>
                </div>
              );
            })}
          </div>

          {/* Formats: Label, Decimal, Hex, Bits */}
          <div className="tag-metrics-row">
            <div className="tag-metric-item">
              <span className="tag-metric-label">Label</span>
              <strong className="tag-metric-value">{label}</strong>
            </div>
            <div className="tag-metric-item">
              <span className="tag-metric-label">Decimal</span>
              <strong className="tag-metric-value tabular-nums">{tagVal}</strong>
            </div>
            <div className="tag-metric-item">
              <span className="tag-metric-label">Hex</span>
              <strong className="tag-metric-value font-mono">{hex}</strong>
            </div>
            <div className="tag-metric-item">
              <span className="tag-metric-label">Bits</span>
              <strong className="tag-metric-value font-mono">{bits}</strong>
            </div>
          </div>

          {/* Timestamp and meaning note */}
          <div className="tag-card-footer">
            <div className="tag-updated-at">
              <Clock size={12} aria-hidden="true" />
              <span>
                Updated {secondsAgo !== null ? formatRelativeAge(secondsAgo) : 'recently'} (
                {formatLocalDateTime(tag.ts)})
              </span>
            </div>
            <div className="tag-meaning-note">
              {meta.description === 'Meaning not yet defined'
                ? 'Meaning not yet defined'
                : meta.description}
            </div>
          </div>
        </div>
      ) : (
        <div className="tag-card-empty">
          <p className="empty-text">No tag data</p>
          <span className="empty-subtext">No tag transmitted by sensor in lookback window.</span>
          <div className="tag-meaning-note">Meaning not yet defined</div>
        </div>
      )}
    </section>
  );
}
