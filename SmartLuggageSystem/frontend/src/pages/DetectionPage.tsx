import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Film, Image as ImageIcon, Play, Square, Upload } from 'lucide-react';
import { apiClient, extractApiError, resolveWsUrl } from '../services/api';
import { DetectionBox } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';
import { useAccessibility } from '../context/AccessibilityContext';

export const DetectionPage: React.FC = () => {
  const { announce } = useAccessibility();
  const [detectorAvailable, setDetectorAvailable] = useState(true);
  const [confidence, setConfidence] = useState(0.25);
  const [annotatedImg, setAnnotatedImg] = useState<string | null>(null);
  const [detections, setDetections] = useState<DetectionBox[]>([]);
  const [videoFrames, setVideoFrames] = useState<Array<{ frame_index: number; timestamp_sec: number; count: number; detections: DetectionBox[]; annotated_image_base64?: string }>>([]);
  const [statusText, setStatusText] = useState('Idle');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Webcam & WebSocket
  const [webcamActive, setWebcamActive] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    apiClient.get('/api/models/status').then((res) => {
      setDetectorAvailable(Boolean(res.data?.object_detector?.loaded));
    }).catch(() => {});
    return () => {
      stopWebcamDetection();
    };
  }, []);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setLoading(true);
    setVideoFrames([]);
    setStatusText('Running YOLOv8 image detection...');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('confidence_threshold', String(confidence));
      const res = await apiClient.post('/api/detection/image', fd);
      setAnnotatedImg(res.data.annotated_image_base64);
      setDetections(res.data.detections || []);
      const count = res.data.count || 0;
      setStatusText(`Detected ${count} suitcase/backpack item(s).`);
      announce(`Detection complete. Found ${count} luggage item${count === 1 ? '' : 's'}.`);
    } catch (err) {
      setError(extractApiError(err, 'Image detection failed.'));
      setStatusText('Error');
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setLoading(true);
    setStatusText('Running YOLOv8 video detection...');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('confidence_threshold', String(confidence));
      fd.append('max_frames', '25');
      fd.append('sample_stride', '4');
      const res = await apiClient.post('/api/detection/video', fd);
      const frames = res.data.frames || [];
      setVideoFrames(frames);
      const firstWithImg = frames.find((f: { annotated_image_base64?: string }) => f.annotated_image_base64);
      if (firstWithImg) {
        setAnnotatedImg(firstWithImg.annotated_image_base64);
        setDetections(firstWithImg.detections || []);
      }
      setStatusText(`Processed ${res.data.frames_processed} video frames (${res.data.total_detections} detections).`);
      announce(`Video detection finished. ${res.data.total_detections} detections across ${res.data.frames_processed} frames.`);
    } catch (err) {
      setError(extractApiError(err, 'Video detection failed.'));
      setStatusText('Error');
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  const startWebcamDetection = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const sessRes = await apiClient.post('/api/detection/start', {
        source: 'webcam',
        confidence_threshold: confidence,
      });
      setSessionId(sessRes.data.session_id);

      const ws = new WebSocket(resolveWsUrl('/ws/live'));
      wsRef.current = ws;
      ws.onopen = () => {
        setWebcamActive(true);
        setStatusText('Live webcam detection active');
        announce('Live webcam luggage detection started.');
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
          const frame_base64 = c.toDataURL('image/jpeg', 0.75);
          ws.send(JSON.stringify({ mode: 'detect', frame_base64, confidence_threshold: confidence }));
        }, 450);
      };
      ws.onmessage = (evt) => {
        const data = JSON.parse(evt.data);
        if (data.error) {
          setError(data.error);
          return;
        }
        setAnnotatedImg(data.annotated_image_base64);
        setDetections(data.detections || []);
      };
      ws.onerror = () => setError('WebSocket connection error during live detection.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to access webcam.');
    }
  };

  const stopWebcamDetection = () => {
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
      apiClient.post('/api/detection/stop', { session_id: sessionId }).catch(() => {});
      setSessionId(null);
    }
    if (webcamActive) {
      setWebcamActive(false);
      setStatusText('Stopped');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#0B192C]">Live Luggage Detection (YOLOv8n)</h1>
          <p className="text-sm text-slate-600 hc-muted">
            Detect suitcases and backpacks from uploaded images, video clips, or live webcam frames with LEFT/CENTER/RIGHT spatial mapping.
          </p>
        </div>
        <StatusBadge status={detectorAvailable ? 'LOADED' : 'UNAVAILABLE'} />
      </div>

      {!detectorAvailable && (
        <div role="alert" className="rounded-lg border border-red-400 bg-red-50 p-4 text-sm font-semibold text-red-900">
          Object detection is currently unavailable because YOLOv8 weights could not be loaded on the backend.
        </div>
      )}

      {/* Controls */}
      <section className="hc-surface bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <label htmlFor="det-conf" className="text-sm font-semibold">Confidence: {confidence.toFixed(2)}</label>
          <input
            id="det-conf"
            type="range"
            min={0.1}
            max={0.85}
            step={0.05}
            value={confidence}
            onChange={(e) => setConfidence(Number(e.target.value))}
          />
        </div>

        <label className="inline-flex items-center gap-2 rounded-lg bg-[#0B192C] hover:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white cursor-pointer min-h-11">
          <ImageIcon className="h-4 w-4" aria-hidden="true" />
          <span>Upload Image</span>
          <input type="file" accept="image/*" onChange={handleImageUpload} disabled={!detectorAvailable || loading} className="sr-only" />
        </label>

        <label className="inline-flex items-center gap-2 rounded-lg bg-blue-800 hover:bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white cursor-pointer min-h-11">
          <Film className="h-4 w-4" aria-hidden="true" />
          <span>Upload Video</span>
          <input type="file" accept="video/*" onChange={handleVideoUpload} disabled={!detectorAvailable || loading} className="sr-only" />
        </label>

        {!webcamActive ? (
          <button
            type="button"
            disabled={!detectorAvailable}
            onClick={startWebcamDetection}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-600 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold text-white min-h-11"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>Start Webcam Detection</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={stopWebcamDetection}
            className="inline-flex items-center gap-2 rounded-lg bg-red-700 hover:bg-red-600 px-4 py-2.5 text-sm font-semibold text-white min-h-11"
          >
            <Square className="h-4 w-4" aria-hidden="true" />
            <span>Stop Webcam</span>
          </button>
        )}

        <span className="text-sm font-medium text-slate-700 hc-muted ml-auto">Status: {statusText}</span>
      </section>

      {error && <div role="alert" className="rounded-lg border border-red-400 bg-red-50 p-4 text-sm text-red-900">{error}</div>}

      <video ref={videoRef} className="hidden" muted playsInline />
      <canvas ref={canvasRef} className="hidden" />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 hc-surface bg-white border border-slate-200 rounded-xl p-4">
          <h2 className="text-base font-bold mb-3">Annotated Detection Output</h2>
          {annotatedImg ? (
            <img src={annotatedImg} alt="Annotated suitcase detections" className="w-full rounded-lg border border-slate-200 bg-slate-900 max-h-[440px] object-contain" />
          ) : (
            <div className="h-72 flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 text-slate-500 text-sm">
              <Camera className="h-10 w-10 mb-2" aria-hidden="true" />
              <span>Upload an image/video or start webcam detection to view bounding boxes.</span>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 hc-surface bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <h2 className="text-base font-bold">Detected Suitcases ({detections.length})</h2>
          {detections.length > 0 ? (
            <ul className="space-y-3">
              {detections.map((det) => (
                <li key={det.detection_index} className="border border-slate-200 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm uppercase">{det.class_label}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800">
                      {det.position} ZONE
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 hc-muted">
                    Confidence: {(det.confidence * 100).toFixed(1)}% · Box: [{det.bbox.join(', ')}]
                  </p>
                  {det.crop_filename && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <img src={det.crop_url || ''} alt="Detected crop" className="h-14 w-14 object-cover rounded border" />
                      <Link
                        to={`/identification?crop=${encodeURIComponent(det.crop_filename)}`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-600 px-3 py-2 text-xs font-semibold text-white"
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        Identify This Crop
                      </Link>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600 hc-muted">No suitcase or backpack detections in current frame.</p>
          )}
        </div>
      </div>

      {videoFrames.length > 0 && (
        <section className="hc-surface bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h2 className="text-base font-bold">Video Frame Summary ({videoFrames.length} frames)</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="py-2 pr-4">Frame</th>
                  <th className="py-2 pr-4">Time (s)</th>
                  <th className="py-2 pr-4">Count</th>
                  <th className="py-2">Positions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {videoFrames.map((fr) => (
                  <tr key={fr.frame_index}>
                    <td className="py-2 pr-4 font-medium">{fr.frame_index}</td>
                    <td className="py-2 pr-4">{fr.timestamp_sec}s</td>
                    <td className="py-2 pr-4">{fr.count}</td>
                    <td className="py-2">{fr.detections.map((d) => `${d.class_label} (${d.position})`).join(', ') || 'None'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
