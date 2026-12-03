import { Calendar, Plus, Tag, Trash2 } from 'lucide-react';
import React, { useState } from 'react';
import { formatLocalDateTime } from '../../utils/time';
import {
  addAnnotation,
  type AnnotationType,
  removeAnnotation,
  type ScoreAnnotation,
} from './scoreAnnotations';

interface AnnotationsPanelProps {
  machineId: string;
  annotations: ScoreAnnotation[];
  onAnnotationsChange: (updated: ScoreAnnotation[]) => void;
}

const PRESET_TYPES: AnnotationType[] = [
  'Known healthy',
  'Known fault',
  'Maintenance done',
  'Custom',
];

export function AnnotationsPanel({
  machineId,
  annotations,
  onAnnotationsChange,
}: AnnotationsPanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [type, setType] = useState<AnnotationType>('Known healthy');
  const [label, setLabel] = useState('');
  const [startLocal, setStartLocal] = useState(() => {
    const d = new Date(Date.now() - 24 * 3600_000);
    return d.toISOString().slice(0, 16);
  });
  const [endLocal, setEndLocal] = useState(() => {
    return new Date().toISOString().slice(0, 16);
  });
  const [note, setNote] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalLabel = label.trim() || type;
    const startIso = new Date(startLocal).toISOString();
    const endIso = new Date(endLocal).toISOString();

    const updated = addAnnotation(machineId, {
      type,
      label: finalLabel,
      startIso,
      endIso,
      note: note.trim(),
    });

    onAnnotationsChange(updated);
    setLabel('');
    setNote('');
    setIsOpen(false);
  };

  const handleDelete = (id: string) => {
    const updated = removeAnnotation(machineId, id);
    onAnnotationsChange(updated);
  };

  return (
    <div className="scores-panel-card">
      <div className="panel-title-row">
        <div className="panel-title-group">
          <Tag size={18} className="text-accent" aria-hidden="true" />
          <h3>Operating Period Annotations (Browser-only)</h3>
        </div>
        <button
          type="button"
          className="btn-secondary sm"
          onClick={() => setIsOpen(!isOpen)}
        >
          <Plus size={14} aria-hidden="true" />
          <span>{isOpen ? 'Cancel' : 'Add Annotation'}</span>
        </button>
      </div>

      <p className="panel-desc">
        Annotate known operating phases (e.g. known healthy operation, maintenance events, known faults)
        to compare health score behaviors against ground truth. Saved locally in browser storage and
        included in Excel export.
      </p>

      {isOpen && (
        <form onSubmit={handleSubmit} className="annotation-form">
          <div className="form-row">
            <div className="form-field">
              <label htmlFor="ann-type">Category</label>
              <select
                id="ann-type"
                value={type}
                onChange={(e) => setType(e.target.value as AnnotationType)}
              >
                {PRESET_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="ann-label">Label</label>
              <input
                id="ann-label"
                type="text"
                placeholder="e.g. Baseline run post-overhaul"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-field">
              <label htmlFor="ann-start">Start Time</label>
              <input
                id="ann-start"
                type="datetime-local"
                value={startLocal}
                required
                onChange={(e) => setStartLocal(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label htmlFor="ann-end">End Time</label>
              <input
                id="ann-end"
                type="datetime-local"
                value={endLocal}
                required
                onChange={(e) => setEndLocal(e.target.value)}
              />
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="ann-note">Notes (optional)</label>
            <input
              id="ann-note"
              type="text"
              placeholder="Observed operating context or notes"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div className="form-actions">
            <button type="submit" className="btn-primary sm">
              Save Annotation
            </button>
          </div>
        </form>
      )}

      {annotations.length === 0 ? (
        <div className="annotations-empty">
          <span>No annotations saved for this machine yet.</span>
        </div>
      ) : (
        <div className="annotations-list">
          {annotations.map((ann) => (
            <div key={ann.id} className="annotation-item">
              <div className="annotation-badge">
                <span className="ann-type-tag">{ann.type}</span>
                <strong>{ann.label}</strong>
              </div>
              <div className="annotation-times">
                <Calendar size={12} aria-hidden="true" />
                <span>
                  {formatLocalDateTime(ann.startIso)} →{' '}
                  {formatLocalDateTime(ann.endIso)}
                </span>
              </div>
              {ann.note && <div className="annotation-note">{ann.note}</div>}
              <button
                type="button"
                className="btn-icon delete-btn"
                title="Delete annotation"
                aria-label={`Delete annotation ${ann.label}`}
                onClick={() => handleDelete(ann.id)}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
