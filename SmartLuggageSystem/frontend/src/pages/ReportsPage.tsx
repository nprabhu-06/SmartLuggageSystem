import React, { useEffect, useState } from 'react';
import { Download, FileBarChart2, RefreshCw } from 'lucide-react';
import { apiClient, extractApiError } from '../services/api';
import { StatusBadge } from '../components/StatusBadge';

type TabKey = 'identifications' | 'unknown' | 'detections' | 'registrations' | 'tracking' | 'audio' | 'evaluation';

export const ReportsPage: React.FC = () => {
  const [tab, setTab] = useState<TabKey>('identifications');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [evalReport, setEvalReport] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTabData = async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string> = {};
      if (startDate) params.start_date = startDate;
      if (endDate) params.end_date = endDate;

      if (tab === 'identifications') {
        const res = await apiClient.get('/api/reports/identifications', { params });
        setRows(res.data.items || []);
      } else if (tab === 'unknown') {
        const res = await apiClient.get('/api/reports/identifications', {
          params: { ...params, status_filter: 'UNKNOWN' },
        });
        setRows(res.data.items || []);
      } else if (tab === 'detections') {
        const res = await apiClient.get('/api/reports/detections', { params });
        setRows(res.data.items || []);
      } else if (tab === 'registrations') {
        const res = await apiClient.get('/api/luggage');
        setRows(res.data.items || []);
      } else if (tab === 'tracking') {
        const res = await apiClient.get('/api/tracking/history');
        setRows(res.data.sessions || []);
      } else if (tab === 'audio') {
        const res = await apiClient.get('/api/audio/history');
        setRows(res.data.items || []);
      } else if (tab === 'evaluation') {
        const res = await apiClient.get('/api/reports/evaluation');
        setEvalReport(res.data.report || null);
      }
    } catch (err) {
      setError(extractApiError(err, 'Failed to load reports.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTabData();
  }, [tab]);

  const exportCategory = tab === 'unknown' ? 'identifications' : tab === 'evaluation' ? 'identifications' : tab;
  const exportUrl = `/api/reports/export?category=${encodeURIComponent(exportCategory)}${
    startDate ? `&start_date=${encodeURIComponent(startDate)}` : ''
  }${endDate ? `&end_date=${encodeURIComponent(endDate)}` : ''}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#0B192C]">Reports &amp; History</h1>
          <p className="text-sm text-slate-600 hc-muted">
            Inspect registration, detection, identification, unknown luggage, tracking, audio logs, and Module 2 benchmark evaluation.
          </p>
        </div>
        <a
          href={exportUrl}
          download
          className="inline-flex items-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white min-h-11"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>Export CSV</span>
        </a>
      </div>

      {/* Tabs + Date Filters */}
      <div className="hc-surface bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div role="tablist" aria-label="Report categories" className="flex flex-wrap gap-2">
          {[
            ['identifications', 'Identifications'],
            ['unknown', 'Unknown Events'],
            ['detections', 'Detections'],
            ['registrations', 'Registrations'],
            ['tracking', 'Tracking Sessions'],
            ['audio', 'Audio Events'],
            ['evaluation', 'Model Evaluation'],
          ].map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              type="button"
              onClick={() => setTab(key as TabKey)}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold min-h-10 ${
                tab === key ? 'bg-[#0B192C] text-white' : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab !== 'evaluation' && (
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-200">
            <label className="text-xs font-semibold">
              From:
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="ml-2 rounded border border-slate-300 px-2 py-1.5 text-xs" />
            </label>
            <label className="text-xs font-semibold">
              To:
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="ml-2 rounded border border-slate-300 px-2 py-1.5 text-xs" />
            </label>
            <button
              type="button"
              onClick={loadTabData}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B192C] px-3 py-1.5 text-xs font-semibold text-white min-h-9"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Apply Filter
            </button>
          </div>
        )}
      </div>

      {error && <div role="alert" className="rounded-lg border border-red-400 bg-red-50 p-4 text-sm text-red-900">{error}</div>}

      {tab === 'evaluation' ? (
        <section className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <FileBarChart2 className="h-5 w-5 text-teal-700" aria-hidden="true" />
            Module 2 Leakage-Free Evaluation Report (88 Real Embeddings)
          </h2>
          {evalReport ? (
            <pre className="bg-slate-900 text-slate-100 rounded-lg p-4 text-xs overflow-x-auto max-h-[480px]">
              {JSON.stringify(evalReport, null, 2)}
            </pre>
          ) : (
            <p className="text-sm text-slate-600">Evaluation artifact not generated yet.</p>
          )}
        </section>
      ) : (
        <section className="hc-surface bg-white border border-slate-200 rounded-xl p-5">
          {rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="py-2 pr-3">ID / Source</th>
                    <th className="py-2 pr-3">Status / Method</th>
                    <th className="py-2 pr-3">Details</th>
                    <th className="py-2">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.slice(0, 100).map((r, i) => (
                    <tr key={i}>
                      <td className="py-2.5 pr-3 font-semibold">
                        {String(r.luggage_id || r.predicted_luggage_id || r.session_id || r.audio_event_id || r.event_id || '—')}
                      </td>
                      <td className="py-2.5 pr-3">
                        {r.status ? <StatusBadge status={String(r.status)} /> : String(r.event_type || r.class_label || '—')}
                      </td>
                      <td className="py-2.5 pr-3">
                        {r.final_similarity !== undefined
                          ? `Score: ${r.final_similarity} (${r.matching_method})`
                          : r.message
                          ? String(r.message)
                          : r.position
                          ? `${r.class_label} · ${r.position} (${r.confidence})`
                          : r.name
                          ? `${r.name} (${r.image_count} embeddings)`
                          : `Frames: ${r.frames_processed ?? '—'}`}
                      </td>
                      <td className="py-2.5 text-slate-500">
                        {String(r.created_at || r.started_at || r.updated_at || '—')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-slate-600 hc-muted">No records available in this category yet.</p>
          )}
        </section>
      )}
    </div>
  );
};
