import React, { useEffect, useState } from 'react';
import { Play, RotateCcw, Send, Volume2, VolumeX } from 'lucide-react';
import { apiClient, extractApiError } from '../services/api';
import { AudioEventItem, LuggageItem } from '../types/api';
import { useAccessibility } from '../context/AccessibilityContext';

const SCENARIOS = [
  { key: 'detected', label: 'Luggage Detected' },
  { key: 'identified', label: 'Luggage Identified' },
  { key: 'left', label: 'On the Left' },
  { key: 'center', label: 'In the Center' },
  { key: 'right', label: 'On the Right' },
  { key: 'approaching', label: 'Approaching' },
  { key: 'moving_away', label: 'Moving Away' },
  { key: 'unknown', label: 'Unknown Luggage' },
  { key: 'uncertain', label: 'Identification Uncertain' },
  { key: 'lost', label: 'Tracked Luggage Lost' },
  { key: 'reappeared', label: 'Luggage Reappeared' },
];

export const AudioGuidancePage: React.FC = () => {
  const {
    audioMuted,
    audioVolume,
    latestSpokenText,
    latestAudioUrl,
    setAudioMuted,
    setAudioVolume,
    announce,
    repeatLatest,
  } = useAccessibility();

  const [luggageList, setLuggageList] = useState<LuggageItem[]>([]);
  const [selectedBag, setSelectedBag] = useState('suitcase_001');
  const [customText, setCustomText] = useState('');
  const [history, setHistory] = useState<AudioEventItem[]>([]);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = async () => {
    try {
      const res = await apiClient.get<{ items: AudioEventItem[] }>('/api/audio/history');
      setHistory(res.data.items);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    apiClient.get('/api/luggage').then((res) => setLuggageList(res.data.items || [])).catch(() => {});
    loadHistory();
  }, []);

  const triggerScenario = async (eventType: string, textOverride?: string) => {
    setGenerating(true);
    setError(null);
    try {
      const res = await apiClient.post<AudioEventItem>('/api/audio/generate', {
        event_type: eventType,
        luggage_id: selectedBag || null,
        custom_text: textOverride || null,
        bypass_cooldown: true,
      });
      announce(res.data.message, res.data.audio_url);
      await loadHistory();
    } catch (err) {
      setError(extractApiError(err, 'Failed to generate audio guidance.'));
    } finally {
      setGenerating(false);
    }
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customText.trim()) return;
    triggerScenario('custom', customText.trim());
    setCustomText('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#0B192C]">Audio Guidance &amp; Spoken Navigation</h1>
        <p className="text-sm text-slate-600 hc-muted">
          Accessible spoken instructions generated on the backend with cooldown protection, priority alerts, and browser playback.
        </p>
      </div>

      {/* Audio Controls */}
      <section className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase text-slate-500">Latest Spoken Instruction</p>
            <p className="text-lg font-bold text-[#0B192C]">{latestSpokenText}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setAudioMuted(!audioMuted)}
              aria-pressed={audioMuted}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold min-h-11"
            >
              {audioMuted ? <VolumeX className="h-4 w-4 text-red-700" /> : <Volume2 className="h-4 w-4 text-teal-700" />}
              <span>{audioMuted ? 'Audio Disabled (Muted)' : 'Audio Enabled'}</span>
            </button>
            <button
              type="button"
              onClick={repeatLatest}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white min-h-11"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Repeat Latest</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-2 border-t border-slate-200">
          <div className="flex items-center gap-3">
            <label htmlFor="audio-vol" className="text-sm font-semibold">
              Volume: {Math.round(audioVolume * 100)}%
            </label>
            <input
              id="audio-vol"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={audioVolume}
              onChange={(e) => setAudioVolume(Number(e.target.value))}
            />
          </div>
          {latestAudioUrl && (
            <audio controls src={latestAudioUrl} className="h-9">
              Your browser does not support HTML5 audio playback.
            </audio>
          )}
        </div>
      </section>

      {error && <div role="alert" className="rounded-lg border border-red-400 bg-red-50 p-4 text-sm text-red-900">{error}</div>}

      {/* Scenario Triggers */}
      <section className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Guidance Announcement Scenarios</h2>
          <select
            aria-label="Select reference luggage for message context"
            value={selectedBag}
            onChange={(e) => setSelectedBag(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">No specific luggage</option>
            {luggageList.map((b) => (
              <option key={b.luggage_id} value={b.luggage_id}>
                {b.luggage_id} ({b.attributes?.color || 'color N/A'})
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {SCENARIOS.map((sc) => (
            <button
              key={sc.key}
              type="button"
              disabled={generating}
              onClick={() => triggerScenario(sc.key)}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 hover:border-teal-700 hover:bg-teal-50 px-3 py-3 text-sm font-semibold min-h-11"
            >
              <Play className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
              <span>{sc.label}</span>
            </button>
          ))}
        </div>

        <form onSubmit={handleCustomSubmit} className="flex flex-wrap gap-3 pt-2">
          <input
            type="text"
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            placeholder="Type custom spoken instruction..."
            aria-label="Custom spoken instruction"
            className="flex-1 min-w-56 rounded-lg border border-slate-300 px-4 py-2.5 text-sm"
          />
          <button
            type="submit"
            disabled={generating || !customText.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0B192C] hover:bg-slate-800 disabled:opacity-50 px-5 py-2.5 text-sm font-semibold text-white min-h-11"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>Speak Custom Message</span>
          </button>
        </form>
      </section>

      {/* Event History */}
      <section className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <h2 className="text-lg font-bold">Audio Event History ({history.length})</h2>
        {history.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="py-2 pr-3">Event</th>
                  <th className="py-2 pr-3">Message</th>
                  <th className="py-2 pr-3">Engine</th>
                  <th className="py-2 pr-3">Playback</th>
                  <th className="py-2">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((ev) => (
                  <tr key={ev.audio_event_id}>
                    <td className="py-2.5 pr-3 font-semibold uppercase text-xs">{ev.event_type}</td>
                    <td className="py-2.5 pr-3">{ev.message}</td>
                    <td className="py-2.5 pr-3 text-xs">{ev.engine_used}</td>
                    <td className="py-2.5 pr-3">
                      {ev.audio_url ? (
                        <button
                          type="button"
                          onClick={() => announce(ev.message, ev.audio_url)}
                          className="inline-flex items-center gap-1 rounded border border-teal-700 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-50"
                        >
                          <Play className="h-3 w-3" /> Play
                        </button>
                      ) : (
                        <span className="text-xs text-slate-500">{ev.trigger_reason}</span>
                      )}
                    </td>
                    <td className="py-2.5 text-xs text-slate-500">{new Date(ev.created_at).toLocaleTimeString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-600 hc-muted">No audio guidance events recorded yet.</p>
        )}
      </section>
    </div>
  );
};
