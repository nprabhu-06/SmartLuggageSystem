import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Briefcase,
  Camera,
  Database,
  Fingerprint,
  HelpCircle,
  RefreshCw,
  Volume2,
} from 'lucide-react';
import { apiClient, extractApiError } from '../services/api';
import { AudioEventItem, IdentificationResult, LuggageItem, SystemStatus } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';

interface ReportsSummary {
  totals: Record<string, number>;
  recent_registrations: LuggageItem[];
  recent_identifications: IdentificationResult[];
  recent_audio_alerts: AudioEventItem[];
}

export const DashboardPage: React.FC = () => {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [summary, setSummary] = useState<ReportsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [sRes, rRes] = await Promise.all([
        apiClient.get<SystemStatus>('/api/system/status'),
        apiClient.get<ReportsSummary>('/api/reports/summary'),
      ]);
      setStatus(sRes.data);
      setSummary(rRes.data);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load dashboard metrics from backend.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#0B192C] hc-surface">System Dashboard</h1>
          <p className="text-sm text-slate-600 hc-muted">
            Live operational overview of registered luggage, active sessions, identifications, and AI model readiness.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0B192C] hover:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white min-h-11"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh Metrics</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-400 bg-red-50 p-4 text-sm font-medium text-red-900">
          {error}
        </div>
      )}

      {status && !status.database.connected && (
        <div role="alert" className="rounded-lg border border-red-400 bg-red-50 p-4 flex items-start gap-3 text-sm text-red-950">
          <AlertTriangle className="h-5 w-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">MongoDB Connection Unavailable ({status.database.mode})</p>
            <p>Ensure MongoDB is running on port 27017 and verify MONGODB_URI in your backend .env configuration.</p>
          </div>
        </div>
      )}

      {status && status.database.mode.startsWith('mongomock') && (
        <div role="status" className="rounded-lg border border-amber-400 bg-amber-50 p-4 flex items-start gap-3 text-sm text-amber-950">
          <AlertTriangle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">Database Running in In-Memory Fallback Mode ({status.database.mode})</p>
            <p>Start MongoDB (`docker compose up -d mongodb` or local `mongod`) and disable `ALLOW_MONGOMOCK_FALLBACK` for persistent storage.</p>
          </div>
        </div>
      )}

      {/* Key Metrics */}
      <section aria-label="Key metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="hc-surface bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-slate-600 hc-muted">
            <span className="text-sm font-medium">Registered Luggage</span>
            <Briefcase className="h-5 w-5 text-blue-700" aria-hidden="true" />
          </div>
          <p className="text-3xl font-bold">{status?.counts.registered_luggage ?? '—'}</p>
          <Link to="/luggage" className="text-xs font-semibold text-teal-700 hover:underline inline-block">
            Manage registry →
          </Link>
        </div>

        <div className="hc-surface bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-slate-600 hc-muted">
            <span className="text-sm font-medium">Active Sessions</span>
            <Camera className="h-5 w-5 text-teal-700" aria-hidden="true" />
          </div>
          <p className="text-3xl font-bold">
            {(status?.counts.active_detection_sessions ?? 0) + (status?.counts.active_tracking_sessions ?? 0)}
          </p>
          <p className="text-xs text-slate-600 hc-muted">
            {status?.counts.active_detection_sessions ?? 0} detection · {status?.counts.active_tracking_sessions ?? 0} tracking
          </p>
        </div>

        <div className="hc-surface bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-slate-600 hc-muted">
            <span className="text-sm font-medium">Identified Luggage</span>
            <Fingerprint className="h-5 w-5 text-emerald-700" aria-hidden="true" />
          </div>
          <p className="text-3xl font-bold">{status?.counts.identified_count ?? '—'}</p>
          <p className="text-xs text-slate-600 hc-muted">
            {status?.counts.uncertain_count ?? 0} uncertain predictions
          </p>
        </div>

        <div className="hc-surface bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-slate-600 hc-muted">
            <span className="text-sm font-medium">Unknown Luggage Events</span>
            <HelpCircle className="h-5 w-5 text-red-700" aria-hidden="true" />
          </div>
          <p className="text-3xl font-bold">{status?.counts.unknown_count ?? '—'}</p>
          <p className="text-xs text-slate-600 hc-muted">
            {status?.counts.audio_events_count ?? 0} audio alerts logged
          </p>
        </div>
      </section>

      {/* Model Availability & Database Status */}
      <section className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Database className="h-5 w-5 text-teal-700" aria-hidden="true" />
            AI Model &amp; Database Availability
          </h2>
          {status && <StatusBadge status={status.status.toUpperCase()} />}
        </div>

        {status && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="border border-slate-200 rounded-lg p-4 flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-sm">{status.models.feature_extractor.name}</p>
                <p className="text-xs text-slate-600 hc-muted">
                  Dim: {status.models.feature_extractor.embedding_dim} · {status.models.feature_extractor.device}
                </p>
              </div>
              <StatusBadge status={status.models.feature_extractor.loaded ? 'LOADED' : 'UNAVAILABLE'} />
            </div>

            <div className="border border-slate-200 rounded-lg p-4 flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-sm">{status.models.siamese_network.name}</p>
                <p className="text-xs text-slate-600 hc-muted">
                  Dim: {status.models.siamese_network.embedding_dim} · Thresh: {status.models.siamese_network.distance_threshold}
                </p>
              </div>
              <StatusBadge status={status.models.siamese_network.loaded ? 'LOADED' : 'UNAVAILABLE'} />
            </div>

            <div className="border border-slate-200 rounded-lg p-4 flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-sm">{status.models.object_detector.name}</p>
                <p className="text-xs text-slate-600 hc-muted">
                  Classes: {status.models.object_detector.target_classes.join(', ') || 'None'}
                </p>
              </div>
              <StatusBadge status={status.models.object_detector.loaded ? 'LOADED' : 'UNAVAILABLE'} />
            </div>

            <div className="border border-slate-200 rounded-lg p-4 flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-sm">{status.models.tracker.name}</p>
                <p className="text-xs text-slate-600 hc-muted">Multi-object tracking + Temporal Re-ID</p>
              </div>
              <StatusBadge status={status.models.tracker.available ? 'LOADED' : 'UNAVAILABLE'} />
            </div>

            <div className="border border-slate-200 rounded-lg p-4 flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-sm">{status.models.audio_guidance.name}</p>
                <p className="text-xs text-slate-600 hc-muted">Spoken alerts &amp; cooldown controller</p>
              </div>
              <StatusBadge status={status.models.audio_guidance.available ? 'LOADED' : 'UNAVAILABLE'} />
            </div>

            <div className="border border-slate-200 rounded-lg p-4 flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-sm">Database ({status.database.mode})</p>
                <p className="text-xs text-slate-600 hc-muted">11 collections indexed</p>
              </div>
              <StatusBadge status={status.database.connected ? 'OPERATIONAL' : 'UNAVAILABLE'} />
            </div>
          </div>
        )}
      </section>

      {/* Recent Registrations & Latest Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">Recent Luggage Registrations</h2>
            <Link to="/register" className="text-sm font-semibold text-teal-700 hover:underline">
              + Register New
            </Link>
          </div>
          {summary?.recent_registrations.length ? (
            <ul className="divide-y divide-slate-200">
              {summary.recent_registrations.map((bag) => (
                <li key={bag.luggage_id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-sm">{bag.luggage_id} — {bag.name}</p>
                    <p className="text-xs text-slate-600 hc-muted">
                      {bag.attributes?.material || 'Unspecified material'} · {bag.image_count} embeddings
                    </p>
                  </div>
                  <StatusBadge status={bag.feature_status.toUpperCase()} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600 hc-muted">No luggage registered yet.</p>
          )}
        </section>

        <section className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Volume2 className="h-5 w-5 text-teal-700" aria-hidden="true" />
              Latest Audio &amp; System Alerts
            </h2>
            <Link to="/audio" className="text-sm font-semibold text-teal-700 hover:underline">
              Audio panel →
            </Link>
          </div>
          {summary?.recent_audio_alerts.length ? (
            <ul className="divide-y divide-slate-200">
              {summary.recent_audio_alerts.map((ev) => (
                <li key={ev.audio_event_id} className="py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase text-teal-800">{ev.event_type}</span>
                    <span className="text-xs text-slate-500">{new Date(ev.created_at).toLocaleTimeString()}</span>
                  </div>
                  <p className="text-sm font-medium">{ev.message}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600 hc-muted">
              No audio alerts triggered yet. Trigger detection, tracking, or guidance events to see live logs.
            </p>
          )}
        </section>
      </div>
    </div>
  );
};
