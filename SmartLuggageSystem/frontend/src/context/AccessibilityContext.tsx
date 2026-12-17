import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiClient } from '../services/api';

interface AccessibilityContextValue {
  highContrast: boolean;
  simplifiedUi: boolean;
  spokenFeedback: boolean;
  audioMuted: boolean;
  audioVolume: number;
  latestSpokenText: string;
  latestAudioUrl: string | null;
  setHighContrast: (v: boolean) => void;
  setSimplifiedUi: (v: boolean) => void;
  setSpokenFeedback: (v: boolean) => void;
  setAudioMuted: (v: boolean) => void;
  setAudioVolume: (v: number) => void;
  announce: (text: string, audioUrl?: string | null) => void;
  repeatLatest: () => void;
}

const AccessibilityContext = createContext<AccessibilityContextValue | undefined>(undefined);

export const AccessibilityProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [highContrast, setHighContrast] = useState<boolean>(false);
  const [simplifiedUi, setSimplifiedUi] = useState<boolean>(false);
  const [spokenFeedback, setSpokenFeedback] = useState<boolean>(true);
  const [audioMuted, setAudioMuted] = useState<boolean>(false);
  const [audioVolume, setAudioVolume] = useState<number>(0.85);
  const [latestSpokenText, setLatestSpokenText] = useState<string>(
    'Smart Luggage Verification System ready.'
  );
  const [latestAudioUrl, setLatestAudioUrl] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .get('/api/settings')
      .then((res) => {
        const acc = res.data?.accessibility;
        const aud = res.data?.audio;
        if (acc) {
          setHighContrast(Boolean(acc.high_contrast));
          setSimplifiedUi(Boolean(acc.simplified_ui));
          setSpokenFeedback(acc.spoken_feedback !== false);
        }
        if (aud) {
          setAudioMuted(aud.enabled === false);
          if (typeof aud.volume === 'number') setAudioVolume(aud.volume);
        }
      })
      .catch(() => {
        // Ignore if backend is still starting up
      });
  }, []);

  const playAudioOrSpeech = useCallback(
    (text: string, audioUrl?: string | null) => {
      if (audioMuted) return;
      if (audioUrl) {
        try {
          const audio = new Audio(audioUrl);
          audio.volume = Math.min(Math.max(audioVolume, 0), 1);
          audio.play().catch(() => {
            if ('speechSynthesis' in window) {
              const utt = new SpeechSynthesisUtterance(text);
              utt.volume = audioVolume;
              window.speechSynthesis.speak(utt);
            }
          });
          return;
        } catch {
          // fallback below
        }
      }
      if (spokenFeedback && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(text);
        utt.volume = Math.min(Math.max(audioVolume, 0), 1);
        window.speechSynthesis.speak(utt);
      }
    },
    [audioMuted, audioVolume, spokenFeedback]
  );

  const announce = useCallback(
    (text: string, audioUrl?: string | null) => {
      setLatestSpokenText(text);
      if (audioUrl !== undefined) setLatestAudioUrl(audioUrl);
      playAudioOrSpeech(text, audioUrl);
    },
    [playAudioOrSpeech]
  );

  const repeatLatest = useCallback(() => {
    if (latestSpokenText) {
      playAudioOrSpeech(latestSpokenText, latestAudioUrl);
    }
  }, [latestAudioUrl, latestSpokenText, playAudioOrSpeech]);

  return (
    <AccessibilityContext.Provider
      value={{
        highContrast,
        simplifiedUi,
        spokenFeedback,
        audioMuted,
        audioVolume,
        latestSpokenText,
        latestAudioUrl,
        setHighContrast,
        setSimplifiedUi,
        setSpokenFeedback,
        setAudioMuted,
        setAudioVolume,
        announce,
        repeatLatest,
      }}
    >
      <div className={highContrast ? 'high-contrast min-h-screen' : 'min-h-screen'}>
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {latestSpokenText}
        </div>
        {children}
      </div>
    </AccessibilityContext.Provider>
  );
};

export function useAccessibility(): AccessibilityContextValue {
  const ctx = useContext(AccessibilityContext);
  if (!ctx) throw new Error('useAccessibility must be used within AccessibilityProvider');
  return ctx;
}
