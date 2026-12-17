import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { apiClient, extractApiError } from '../services/api';
import { RuntimeSettings, SystemStatus } from '../types/api';
import { useAccessibility } from '../context/AccessibilityContext';
import { StatusBadge } from '../components/StatusBadge';

export const SettingsPage: React.FC = () => {
  const {
    highContrast,
    simplifiedUi,
    spokenFeedback,
    setHighContrast,
    setSimplifiedUi,
    setSpokenFeedback,
    setAudioMuted,
    setAudioVolume,
    announce,
  } = useAccessibility();

  const [cfg, setCfg] = useState<RuntimeSettings | null>(null);
  const [sysStatus, setSysStatus] = useState<SystemStatus | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiClient.get<RuntimeSettings>('/api/settings'),
      apiClient.get<SystemStatus>('/api/system/status'),
    ])
      .then(([sRes, stRes]) => {
        setCfg(sRes.data);
        setSysStatus(stRes.data);
      })
      .catch((err) => setError(extractApiError(err, 'Unable to load settings.')));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfg) return;
    setSaving(true);
    setSavedMsg(null);
    setError(null);
    try {
      const payload: RuntimeSettings = {
        ...cfg,
        accessibility: {
          high_contrast: highContrast,
          simplified_ui: simplifiedUi,
          spoken_feedback: spokenFeedback,
        },
      };
      const res = await apiClient.put<RuntimeSettings>('/api/settings', payload);
      setCfg(res.data);
      setAudioMuted(res.data.audio.enabled === false);
      setAudioVolume(res.data.audio.volume);
      const msg = 'System and accessibility settings saved.';
      setSavedMsg(msg);
      announce(msg);
    } catch (err) {
      setError(extractApiError(err, 'Failed to save settings.'));
    } finally {
      setSaving(false);
    }
  };

  if (!cfg) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Settings</h1>
        {error ? <p className="text-red-700 text-sm">{error}</p> : <p className="text-sm text-slate-600">Loading settings...</p>}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#0B192C]">Settings</h1>
        <p className="text-sm text-slate-600 hc-muted">
          Configure accessibility modes, audio guidance, detection thresholds, identification fusion weights, and backend connectivity.
        </p>
      </div>

      {/* Backend Connection Status */}
      {sysStatus && (
        <section className="hc-surface bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold">Backend &amp; Database Connection</h2>
            <p className="text-xs text-slate-600 hc-muted">
              Database Mode: {sysStatus.database.mode} · Environment: {sysStatus.environment}
            </p>
          </div>
          <StatusBadge status={sysStatus.database.connected ? 'OPERATIONAL' : 'UNAVAILABLE'} />
        </section>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        <section className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <h2 className="text-lg font-bold">Accessibility Preferences</h2>
          <label className="flex items-center gap-3 text-sm font-medium">
            <input type="checkbox" checked={highContrast} onChange={(e) => setHighContrast(e.target.checked)} />
            High Contrast Mode (dark background with high-visibility borders)
          </label>
          <label className="flex items-center gap-3 text-sm font-medium">
            <input type="checkbox" checked={simplifiedUi} onChange={(e) => setSimplifiedUi(e.target.checked)} />
            Simplified Navigation Interface
          </label>
          <label className="flex items-center gap-3 text-sm font-medium">
            <input type="checkbox" checked={spokenFeedback} onChange={(e) => setSpokenFeedback(e.target.checked)} />
            Spoken Feedback for Important Actions
          </label>
        </section>

        <section className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-bold">Audio Guidance Configuration</h2>
          <label className="flex items-center gap-3 text-sm font-medium">
            <input
              type="checkbox"
              checked={cfg.audio.enabled}
              onChange={(e) => setCfg({ ...cfg, audio: { ...cfg.audio, enabled: e.target.checked } })}
            />
            Enable Spoken Audio Announcements
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Volume (0–1)</label>
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={cfg.audio.volume}
                onChange={(e) => setCfg({ ...cfg, audio: { ...cfg.audio, volume: Number(e.target.value) } })}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Cooldown (seconds)</label>
              <input
                type="number"
                min={0}
                max={30}
                step={0.5}
                value={cfg.audio.cooldown_seconds}
                onChange={(e) => setCfg({ ...cfg, audio: { ...cfg.audio, cooldown_seconds: Number(e.target.value) } })}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">TTS Engine</label>
              <select
                value={cfg.audio.tts_engine}
                onChange={(e) => setCfg({ ...cfg, audio: { ...cfg.audio, tts_engine: e.target.value } })}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="auto">Auto (gTTS with pyttsx3 offline fallback)</option>
                <option value="gtts">gTTS (Online MP3)</option>
                <option value="pyttsx3">pyttsx3 (Offline WAV)</option>
              </select>
            </div>
          </div>
        </section>

        <section className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-bold">Detection &amp; Identification Thresholds</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">YOLO Confidence Threshold</label>
              <input
                type="number"
                min={0.05}
                max={0.95}
                step={0.05}
                value={cfg.detection.confidence_threshold}
                onChange={(e) =>
                  setCfg({ ...cfg, detection: { ...cfg.detection, confidence_threshold: Number(e.target.value) } })
                }
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Unknown Rejection Threshold</label>
              <input
                type="number"
                min={0.1}
                max={0.95}
                step={0.01}
                value={cfg.identification.unknown_threshold}
                onChange={(e) =>
                  setCfg({ ...cfg, identification: { ...cfg.identification, unknown_threshold: Number(e.target.value) } })
                }
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Uncertainty Margin</label>
              <input
                type="number"
                min={0}
                max={0.3}
                step={0.01}
                value={cfg.identification.uncertainty_margin}
                onChange={(e) =>
                  setCfg({ ...cfg, identification: { ...cfg.identification, uncertainty_margin: Number(e.target.value) } })
                }
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Aggregation Strategy</label>
              <select
                value={cfg.identification.aggregation}
                onChange={(e) =>
                  setCfg({ ...cfg, identification: { ...cfg.identification, aggregation: e.target.value } })
                }
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="max">Max Similarity</option>
                <option value="mean_top_k">Mean Top-3</option>
                <option value="mean">Mean All Views</option>
                <option value="representative">Representative Centroid</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Visual Weight</label>
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={cfg.identification.weights.visual}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    identification: {
                      ...cfg.identification,
                      weights: { ...cfg.identification.weights, visual: Number(e.target.value) },
                    },
                  })
                }
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Tactile Weight</label>
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={cfg.identification.weights.tactile}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    identification: {
                      ...cfg.identification,
                      weights: { ...cfg.identification.weights, tactile: Number(e.target.value) },
                    },
                  })
                }
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
        </section>

        {error && <div role="alert" className="rounded-lg border border-red-400 bg-red-50 p-4 text-sm text-red-900">{error}</div>}
        {savedMsg && <div role="status" className="rounded-lg border border-emerald-400 bg-emerald-50 p-4 text-sm font-semibold text-emerald-900">{savedMsg}</div>}

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0B192C] hover:bg-slate-800 disabled:opacity-60 px-6 py-3 text-base font-semibold text-white min-h-12"
        >
          <Save className="h-5 w-5" aria-hidden="true" />
          <span>{saving ? 'Saving Settings...' : 'Save Settings'}</span>
        </button>
      </form>
    </div>
  );
};
