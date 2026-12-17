import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { DetectionBox, GuidanceCue, TrackItem } from '../types/api';
import { useAccessibility } from '../context/AccessibilityContext';

export interface AnalyzedVideoFrame {
  frame_index: number;
  timestamp_sec: number;
  detections?: DetectionBox[];
  tracks?: TrackItem[];
}

interface VideoOverlayPlayerProps {
  videoUrl: string;
  frameWidth: number;
  frameHeight: number;
  frames: AnalyzedVideoFrame[];
  guidanceTimeline: GuidanceCue[];
  mode: 'detection' | 'tracking';
  onActiveFrameChange?: (frame: AnalyzedVideoFrame | null) => void;
}

export const VideoOverlayPlayer: React.FC<VideoOverlayPlayerProps> = ({
  videoUrl,
  frameWidth,
  frameHeight,
  frames,
  guidanceTimeline,
  mode,
  onActiveFrameChange,
}) => {
  const { announce } = useAccessibility();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameIdxRef = useRef<number | null>(null);
  const spokenCueIndicesRef = useRef<Set<number>>(new Set());
  const prevTimeRef = useRef<number>(0);

  const [activeCue, setActiveCue] = useState<GuidanceCue | null>(
    guidanceTimeline.length > 0 ? guidanceTimeline[0] : null
  );

  const findNearestFrame = useCallback(
    (t: number): AnalyzedVideoFrame | null => {
      if (!frames.length) return null;
      let best = frames[0];
      let bestDiff = Math.abs(frames[0].timestamp_sec - t);
      for (let i = 1; i < frames.length; i++) {
        const diff = Math.abs(frames[i].timestamp_sec - t);
        if (diff < bestDiff) {
          best = frames[i];
          bestDiff = diff;
        }
      }
      return bestDiff <= 0.8 ? best : null;
    },
    [frames]
  );

  const drawBoxesForTime = useCallback(
    (t: number) => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas) return;

      const dispW = video.clientWidth || 640;
      const dispH = video.clientHeight || 360;
      if (canvas.width !== dispW || canvas.height !== dispH) {
        canvas.width = dispW;
        canvas.height = dispH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const srcW = frameWidth || video.videoWidth || dispW;
      const srcH = frameHeight || video.videoHeight || dispH;
      const sx = canvas.width / Math.max(srcW, 1);
      const sy = canvas.height / Math.max(srcH, 1);

      const fr = findNearestFrame(t);
      if (fr?.frame_index !== lastFrameIdxRef.current) {
        lastFrameIdxRef.current = fr ? fr.frame_index : null;
        onActiveFrameChange?.(fr);
      }

      if (!fr) return;
      const items = mode === 'tracking' ? fr.tracks || [] : fr.detections || [];

      for (const item of items) {
        const [x1, y1, x2, y2] = item.bbox;
        const bx = x1 * sx;
        const by = y1 * sy;
        const bw = Math.max(2, (x2 - x1) * sx);
        const bh = Math.max(2, (y2 - y1) * sy);

        const idStatus = item.identification_status || 'UNKNOWN';
        const isReg = idStatus === 'IDENTIFIED';
        const color = isReg ? '#10b981' : idStatus === 'UNCERTAIN' ? '#f59e0b' : '#ef4444';

        // Highlight box with subtle tint + bold border
        ctx.fillStyle = isReg ? 'rgba(16, 185, 129, 0.14)' : 'rgba(245, 158, 11, 0.10)';
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = color;
        ctx.lineWidth = 3.5;
        ctx.strokeRect(bx, by, bw, bh);

        const regId =
          mode === 'tracking'
            ? (item as TrackItem).registered_luggage_id
            : (item as DetectionBox).predicted_luggage_id;
        const sim = item.similarity;
        const prefix = mode === 'tracking' ? `${(item as TrackItem).track_label} · ` : '';
        const idPart = isReg && regId ? `REGISTERED: ${regId}` : idStatus;
        const simPart = typeof sim === 'number' ? ` (${sim.toFixed(2)})` : '';
        const dirPart = mode === 'tracking' ? ` · ${(item as TrackItem).direction}` : '';
        const label = `${prefix}${idPart}${simPart} · ${item.position}${dirPart}`;

        ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
        const textW = ctx.measureText(label).width;
        const pillH = 24;
        const pillY = by > pillH + 4 ? by - pillH - 2 : by + 4;
        const pillX = Math.max(4, Math.min(bx, canvas.width - textW - 18));

        ctx.fillStyle = color;
        ctx.fillRect(pillX, pillY, textW + 14, pillH);
        ctx.fillStyle = '#08111e';
        ctx.fillText(label, pillX + 7, pillY + 16);
      }
    },
    [findNearestFrame, frameHeight, frameWidth, mode, onActiveFrameChange]
  );

  const checkGuidanceCues = useCallback(
    (t: number) => {
      if (t + 0.3 < prevTimeRef.current) {
        spokenCueIndicesRef.current.clear();
      }
      prevTimeRef.current = t;

      for (let i = 0; i < guidanceTimeline.length; i++) {
        const cue = guidanceTimeline[i];
        if (t >= cue.timestamp_sec && !spokenCueIndicesRef.current.has(i)) {
          spokenCueIndicesRef.current.add(i);
          setActiveCue(cue);
          announce(cue.message, cue.audio_url || null);
          break;
        }
      }
    },
    [announce, guidanceTimeline]
  );

  useEffect(() => {
    spokenCueIndicesRef.current.clear();
    lastFrameIdxRef.current = null;
    prevTimeRef.current = 0;
    setActiveCue(guidanceTimeline[0] || null);
  }, [videoUrl, frames, guidanceTimeline]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const tick = () => {
      drawBoxesForTime(video.currentTime);
      checkGuidanceCues(video.currentTime);
      if (!video.paused && !video.ended) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    const handlePlay = () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(tick);
    };
    const handlePauseOrSeek = () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      drawBoxesForTime(video.currentTime);
    };
    const handleLoaded = () => {
      drawBoxesForTime(0);
      video.play().catch(() => {
        // Browser may block autoplay if user hasn't interacted; controls allow clicking play
      });
    };

    video.addEventListener('play', handlePlay);
    video.addEventListener('pause', handlePauseOrSeek);
    video.addEventListener('ended', handlePauseOrSeek);
    video.addEventListener('seeked', handlePauseOrSeek);
    video.addEventListener('loadeddata', handleLoaded);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      video.removeEventListener('play', handlePlay);
      video.removeEventListener('pause', handlePauseOrSeek);
      video.removeEventListener('ended', handlePauseOrSeek);
      video.removeEventListener('seeked', handlePauseOrSeek);
      video.removeEventListener('loadeddata', handleLoaded);
    };
  }, [checkGuidanceCues, drawBoxesForTime]);

  const jumpToCue = (cue: GuidanceCue) => {
    if (videoRef.current) {
      videoRef.current.currentTime = cue.timestamp_sec;
      drawBoxesForTime(cue.timestamp_sec);
    }
    setActiveCue(cue);
    announce(cue.message, cue.audio_url || null);
  };

  return (
    <div className="space-y-3">
      <div className="relative w-full rounded-lg overflow-hidden bg-slate-950 border border-slate-300">
        <video
          ref={videoRef}
          src={videoUrl}
          controls
          playsInline
          className="w-full h-auto block max-h-[460px]"
        />
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute top-0 left-0 w-full h-full"
          aria-hidden="true"
        />
      </div>

      {activeCue && (
        <div
          role="status"
          className="rounded-lg border border-teal-700 bg-teal-50 px-4 py-3 flex items-center justify-between gap-3 text-sm text-teal-950"
        >
          <div className="flex items-center gap-2 font-semibold">
            <Volume2 className="h-5 w-5 text-teal-700 shrink-0" aria-hidden="true" />
            <span>{activeCue.message}</span>
          </div>
          <span className="text-xs font-mono text-teal-800 shrink-0">
            @{activeCue.timestamp_sec.toFixed(2)}s
          </span>
        </div>
      )}

      {guidanceTimeline.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase text-slate-600">
            Spoken Instruction Timeline ({guidanceTimeline.length} cues — click to replay)
          </p>
          <div className="flex flex-wrap gap-2">
            {guidanceTimeline.map((cue, idx) => (
              <button
                key={`${cue.timestamp_sec}_${idx}`}
                type="button"
                onClick={() => jumpToCue(cue)}
                className="rounded-md border border-slate-300 bg-white hover:border-teal-700 hover:bg-teal-50 px-2.5 py-1.5 text-xs text-left"
              >
                <span className="font-mono font-bold text-teal-800 mr-1.5">
                  {cue.timestamp_sec.toFixed(1)}s
                </span>
                <span>{cue.message}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
