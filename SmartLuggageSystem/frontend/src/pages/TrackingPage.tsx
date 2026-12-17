import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Film, Play, Radio, Square } from 'lucide-react';
import { apiClient, extractApiError, resolveWsUrl } from '../services/api';
import { GuidanceCue, LuggageItem, TrackItem } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';
import { AnalyzedVideoFrame, VideoOverlayPlayer } from '../components/VideoOverlayPlayer';
import { useAccessibility } from '../context/AccessibilityContext';

export const TrackingPage: React.FC = () => {
  const { announce } = useAccessibility();
  const [luggageList, setLuggageList] = useState<LuggageItem[]>([]);
  const [targetBagId, setTargetBagId] = useState<string>('');
  const [annotatedImg, setAnnotatedImg] = useState<string | null>(null);
  const [tracks, setTracks] = useState<TrackItem[]>([]);
  const [historyEvents, setHistoryEvents] = useState<Array<Record<string, unknown>>>([]);

  // Video playback state
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoDims, setVideoDims] = useState<{ width: number; height: number }>({ width: 1280, height: 720 });
  const [videoFrames, setVideoFrames] = useState<AnalyzedVideoFrame[]>([]);
  const [guidanceTimeline, setGuidanceTimeline] = useState<GuidanceCue[]>([]);
  const [registeredMatches, setRegisteredMatches] = useState<string[]>([]);

  const [trackingActive, setTrackingActive] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [lastTimestamp, setLastTimestamp] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const fetchHistory = async () => {
    try {
      const res = await apiClient.get('/api/tracking/history?limit=40');
      setHistoryEvents(res.data.events || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    apiClient.get('/api/luggage').then((res) => {
      const items: LuggageItem[] = res.data.items || [];
      setLuggageList(items);
    }).catch(() => {});
    fetchHistory();
    return () => {
      stopLiveTracking();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  const handleActiveVideoFrame = useCallback((fr: AnalyzedVideoFrame | null) => {
    if (fr) {
      setTracks(fr.tracks || []);
    } else {
      setTracks([]);
    }
  }, []);

  const handleTrackVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setError(null);
    setAnnotatedImg(null);
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    const localVideoUrl = URL.createObjectURL(file);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (targetBagId) fd.append('target_luggage_id', targetBagId);
      fd.append('max_frames', '80');
      const res = await apiClient.post('/api/tracking/video', fd);
      const frames: AnalyzedVideoFrame[] = res.data.frames || [];
      setVideoUrl(localVideoUrl);
      setVideoDims({
        width: res.data.frame_width || 1280,
        height: res.data.frame_height || 720,
      });
      setVideoFrames(frames);
      setGuidanceTimeline(res.data.guidance_timeline || []);
      const matches: string[] = res.data.registered_matches || [];
      setRegisteredMatches(matches);
      const firstWithTracks = frames.find((f) => (f.tracks || []).length > 0) || frames[0];
      setTracks(firstWithTracks ? firstWithTracks.tracks || [] : []);
      setLastTimestamp(new Date().toISOString());
      await fetchHistory();
      if (matches.length > 0) {
        announce(`Registered suitcase ${matches.join(', ')} tracked across video. Playing with audio guidance.`);
      } else {
        announce(`Video tracking complete. ${res.data.unique_track_count} unique tracks observed.`);
      }
    } catch (err) {
      URL.revokeObjectURL(localVideoUrl);
      setError(extractApiError(err, 'Video tracking failed.'));
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  const startLiveTracking = async () => {
    setError(null);
    if (videoUrl) {
      URL.revokeObjectURL(videoUrl);
      setVideoUrl(null);
    }
    setVideoFrames([]);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const sessRes = await apiClient.post('/api/tracking/start', { target_luggage_id: targetBagId || null });
      setSessionId(sessRes.data.session_id);

      const ws = new WebSocket(resolveWsUrl('/ws/live'));
      wsRef.current = ws;
      ws.onopen = () => {
        setTrackingActive(true);
        announce(`Live luggage tracking started for ${targetBagId || 'all registered luggage'}.`);
        timerRef.current = window.setInterval(() => {
          if (!videoRef.current || !canvasRef.current || ws.readyState !== WebSocket.OPEN) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (!v.videoWidth || !v.videoHeight) return;
          c.width = 480;
          c.height = Math.round((v.videoHeight / v.videoWidth) * 480);
          const ctx = c.getContext('2d');
          if (!ctx) return;
          ctx.drawImage(v, 0, 0, c.width, c.height);
          ws.send(
            JSON.stringify({
              mode: 'track',
              target_luggage_id: targetBagId || null,
              frame_base64: c.toDataURL('image/jpeg', 0.75),
            })
          );
        }, 500);
      };
      ws.onmessage = (evt) => {
        const data = JSON.parse(evt.data);
        if (data.error) {
          setError(data.error);
          return;
        }
        setAnnotatedImg(data.annotated_image_base64);
        setTracks(data.tracks || []);
        setLastTimestamp(new Date().toISOString());
        if (data.audio_alert?.message) {
          announce(data.audio_alert.message, data.audio_alert.audio_url);
        }
      };
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start webcam tracking.');
    }
  };

  const stopLiveTracking = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (sessionId) {
      apiClient.post('/api/tracking/stop', { session_id: sessionId }).catch(() => {});
      setSessionId(null);
    }
    if (trackingActive) {
      setTrackingActive(false);
      fetchHistory();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#0B192C]">Multi-Object Tracking (ByteTrack)</h1>
          <p className="text-sm text-slate-600 hc-muted">
            Tracks temporary <strong>TRACK_XXX</strong> IDs across video playback and associates registered luggage identities with live spoken guidance.
          </p>
        </div>
        <StatusBadge status={trackingActive ? 'OPERATIONAL' : videoUrl ? 'COMPLETED' : 'IDLE'} />
      </div>

      <section className="hc-surface bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <label htmlFor="target-luggage" className="text-sm font-semibold">Target Luggage:</label>
          <select
            id="target-luggage"
            value={targetBagId}
            onChange={(e) => setTargetBagId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">Identify Any Registered Luggage</option>
            {luggageList.map((b) => (
              <option key={b.luggage_id} value={b.luggage_id}>
                {b.luggage_id} — {b.name}
              </option>
            ))}
          </select>
        </div>

        <label className="inline-flex items-center gap-2 rounded-lg bg-blue-800 hover:bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white cursor-pointer min-h-11">
          <Film className="h-4 w-4" aria-hidden="true" />
          <span>{loading ? 'Tracking Video...' : 'Track Uploaded Video'}</span>
          <input type="file" accept="video/*" onChange={handleTrackVideo} disabled={loading} className="sr-only" />
        </label>

        {!trackingActive ? (
          <button
            type="button"
            onClick={startLiveTracking}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white min-h-11"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>Start Live Tracking</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={stopLiveTracking}
            className="inline-flex items-center gap-2 rounded-lg bg-red-700 hover:bg-red-600 px-4 py-2.5 text-sm font-semibold text-white min-h-11"
          >
            <Square className="h-4 w-4" aria-hidden="true" />
            <span>Stop Tracking</span>
          </button>
        )}

        {lastTimestamp && (
          <span className="text-xs text-slate-600 ml-auto">
            Last detected: {new Date(lastTimestamp).toLocaleTimeString()}
          </span>
        )}
      </section>

      {registeredMatches.length > 0 && (
        <div role="status" className="rounded-xl border-2 border-emerald-700 bg-emerald-50 p-4 flex items-center gap-3 text-emerald-950">
          <CheckCircle2 className="h-6 w-6 text-emerald-700 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-bold text-base">
              Registered Suitcase Verified During Tracking: {registeredMatches.join(', ')}
            </p>
            <p className="text-sm">
              Press play (or click any cue) to watch the tracked bounding box and hear directional guidance.
            </p>
          </div>
        </div>
      )}

      {error && <div role="alert" className="rounded-lg border border-red-400 bg-red-50 p-4 text-sm text-red-900">{error}</div>}
      <video ref={videoRef} className="hidden" muted playsInline />
      <canvas ref={canvasRef} className="hidden" />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 hc-surface bg-white border border-slate-200 rounded-xl p-4">
          <h2 className="text-base font-bold mb-3">
            {videoUrl ? 'Live Highlighted Tracking Playback' : 'Annotated Tracking Stream'}
          </h2>
          {videoUrl ? (
            <VideoOverlayPlayer
              videoUrl={videoUrl}
              frameWidth={videoDims.width}
              frameHeight={videoDims.height}
              frames={videoFrames}
              guidanceTimeline={guidanceTimeline}
              mode="tracking"
              onActiveFrameChange={handleActiveVideoFrame}
            />
          ) : annotatedImg ? (
            <img src={annotatedImg} alt="Annotated luggage tracks" className="w-full rounded-lg border bg-slate-900 max-h-[420px] object-contain" />
          ) : (
            <div className="h-72 flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 text-slate-500 text-sm">
              <Radio className="h-10 w-10 mb-2" aria-hidden="true" />
              <span>Upload a video or start live webcam tracking to view tracks.</span>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 hc-surface bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <h2 className="text-base font-bold">Active Tracked Objects ({tracks.length})</h2>
          {tracks.length > 0 ? (
            <ul className="space-y-2.5">
              {tracks.map((t) => (
                <li key={t.track_label} className="border border-slate-200 rounded-lg p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-sm text-blue-900">{t.track_label}</span>
                    <StatusBadge status={t.identification_status} />
                  </div>
                  <p className="text-sm">
                    Registered ID: <strong>{t.registered_luggage_id || 'Unassigned'}</strong> (sim: {t.similarity})
                  </p>
                  <p className="text-xs text-slate-600 hc-muted">
                    Zone: <strong>{t.position}</strong> · Motion: <strong>{t.direction}</strong> · Conf: {(t.confidence * 100).toFixed(1)}%
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600 hc-muted">No active tracks in current frame.</p>
          )}
        </div>
      </div>

      {/* Persistent Tracking History */}
      <section className="hc-surface bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h2 className="text-base font-bold">Recent Tracking Events Log</h2>
        {historyEvents.length > 0 ? (
          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="py-2 pr-3">Track ID</th>
                  <th className="py-2 pr-3">Registered ID</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Zone</th>
                  <th className="py-2 pr-3">Direction</th>
                  <th className="py-2">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {historyEvents.slice(0, 25).map((ev, idx) => (
                  <tr key={idx}>
                    <td className="py-2 pr-3 font-mono font-semibold">{String(ev.track_label)}</td>
                    <td className="py-2 pr-3">{ev.registered_luggage_id ? String(ev.registered_luggage_id) : '—'}</td>
                    <td className="py-2 pr-3">{String(ev.identification_status)}</td>
                    <td className="py-2 pr-3">{String(ev.position)}</td>
                    <td className="py-2 pr-3">{String(ev.direction)}</td>
                    <td className="py-2">{String(ev.timestamp_sec)}s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-600 hc-muted">No tracking events logged yet.</p>
        )}
      </section>
    </div>
  );
};
