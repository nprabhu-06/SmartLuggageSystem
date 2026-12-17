import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Briefcase,
  Camera,
  CheckCircle2,
  Eye,
  Fingerprint,
  LogIn,
  Radio,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import { apiClient, extractApiError } from '../services/api';
import { useAccessibility } from '../context/AccessibilityContext';

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const { announce } = useAccessibility();
  const [username, setUsername] = useState('');
  const [role, setRole] = useState('traveler');
  const [loginMsg, setLoginMsg] = useState<string | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginMsg(null);
    setSubmitting(true);
    try {
      const res = await apiClient.post('/api/auth/session', { username, role });
      localStorage.setItem('smart_luggage_user', JSON.stringify(res.data));
      const msg = `Signed in as ${res.data.username}. Opening dashboard.`;
      setLoginMsg(msg);
      announce(msg);
      setTimeout(() => navigate('/dashboard'), 600);
    } catch (err) {
      setLoginError(extractApiError(err, 'Unable to start session.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-[#0B192C] text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-lg bg-teal-600 flex items-center justify-center">
              <Briefcase className="h-6 w-6 text-white" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-bold leading-tight">
                Smart Luggage Verification &amp; Multimodal Similarity System
              </h1>
              <p className="text-xs text-slate-300">Accessible Assistive Baggage Recognition</p>
            </div>
          </div>
          <nav aria-label="Landing quick links" className="flex items-center gap-3">
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-2 rounded-lg bg-teal-600 hover:bg-teal-500 px-5 py-2.5 text-sm font-semibold text-white min-h-11"
            >
              <span>Open Dashboard</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </nav>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-10 space-y-12">
        {/* Hero + Session Login */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 space-y-6">
            <span className="inline-flex items-center gap-2 rounded-md bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-semibold text-blue-900">
              <Eye className="h-4 w-4 text-blue-700" aria-hidden="true" />
              Designed for Visually Impaired Travelers
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold text-[#0B192C] leading-tight">
              Reliable Luggage Identification, Conveyor Tracking, and Spoken Guidance
            </h2>
            <p className="text-lg text-slate-700 leading-relaxed">
              Airport baggage carousels carry dozens of visually similar suitcases. This system
              combines ResNet50 visual embeddings, deterministic tactile descriptors, Siamese
              verification, YOLOv8 detection, ByteTrack tracking, and accessible spoken directions
              so visually impaired travelers can safely confirm and locate their bag.
            </p>
            <div className="flex flex-wrap gap-4">
              <Link
                to="/dashboard"
                className="inline-flex items-center gap-2 rounded-lg bg-[#0B192C] hover:bg-slate-800 px-6 py-3.5 text-base font-semibold text-white min-h-12"
              >
                <span>Go to Dashboard</span>
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </Link>
              <Link
                to="/register"
                className="inline-flex items-center gap-2 rounded-lg border-2 border-[#0B192C] bg-white hover:bg-slate-100 px-6 py-3.5 text-base font-semibold text-[#0B192C] min-h-12"
              >
                <span>Register Luggage</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
            <h3 className="text-xl font-bold text-[#0B192C] mb-1">Traveler / Operator Session</h3>
            <p className="text-sm text-slate-600 mb-5">
              Sign in to log your session in MongoDB, or proceed directly to the dashboard.
            </p>
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="session-username" className="block text-sm font-semibold text-slate-800 mb-1">
                  Username
                </label>
                <input
                  id="session-username"
                  type="text"
                  required
                  minLength={2}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. traveler_01"
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 text-base text-slate-900"
                />
              </div>
              <div>
                <label htmlFor="session-role" className="block text-sm font-semibold text-slate-800 mb-1">
                  Role
                </label>
                <select
                  id="session-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 text-base text-slate-900 bg-white"
                >
                  <option value="traveler">Visually Impaired Traveler</option>
                  <option value="assistant">Airport Accessibility Assistant</option>
                  <option value="admin">System Administrator</option>
                </select>
              </div>
              {loginError && (
                <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-800">
                  {loginError}
                </div>
              )}
              {loginMsg && (
                <div role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-900">
                  {loginMsg}
                </div>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-600 disabled:opacity-60 px-5 py-3.5 text-base font-semibold text-white min-h-12"
              >
                <LogIn className="h-5 w-5" aria-hidden="true" />
                <span>{submitting ? 'Starting Session...' : 'Sign In & Open Dashboard'}</span>
              </button>
            </form>
          </div>
        </section>

        {/* How It Works */}
        <section aria-labelledby="how-it-works-heading" className="space-y-6">
          <h2 id="how-it-works-heading" className="text-2xl font-bold text-[#0B192C]">
            How the 6-Module Pipeline Works
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              {
                icon: Briefcase,
                title: '1. Multimodal Registration',
                desc: 'Capture multiple luggage views and physical tactile descriptors (material, surface, handle, wheels, strap) without fabricating missing properties.',
              },
              {
                icon: Fingerprint,
                title: '2. ResNet50 & Siamese Matching',
                desc: 'Extract L2-normalized 2048-D visual embeddings and 256-D Siamese similarity scores with explicit UNKNOWN and UNCERTAIN rejection thresholds.',
              },
              {
                icon: Camera,
                title: '3. YOLOv8 Suitcase Detection',
                desc: 'Locate suitcases and backpacks in conveyor frames, extract cropped ROIs, and classify horizontal position into LEFT, CENTER, or RIGHT.',
              },
              {
                icon: Radio,
                title: '4. ByteTrack Multi-Object Tracking',
                desc: 'Assign temporary TRACK IDs across frames, monitor movement direction, and link to a registered luggage ID only with sufficient temporal evidence.',
              },
              {
                icon: Volume2,
                title: '5. Accessible Audio Guidance',
                desc: 'Generate spoken navigation instructions with cooldown suppression, priority safety alerts, repeat button, mute, and volume control.',
              },
              {
                icon: ShieldCheck,
                title: '6. Safety & High-Contrast UI',
                desc: 'Full keyboard navigation, screen-reader live regions, optional high-contrast theme, simplified mode, and audit-ready MongoDB history.',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <article key={card.title} className="bg-white border border-slate-200 rounded-xl p-6 space-y-2.5">
                  <div className="h-10 w-10 rounded-lg bg-slate-100 flex items-center justify-center">
                    <Icon className="h-5 w-5 text-teal-700" aria-hidden="true" />
                  </div>
                  <h3 className="text-lg font-bold text-[#0B192C]">{card.title}</h3>
                  <p className="text-sm text-slate-700 leading-relaxed">{card.desc}</p>
                </article>
              );
            })}
          </div>
        </section>

        <section className="bg-[#0B192C] text-white rounded-xl p-6 sm:p-8 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-bold flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-teal-400" aria-hidden="true" />
              Ready to verify or register luggage?
            </h2>
            <p className="text-sm text-slate-300">
              All models, multimodal embeddings, and tracking pipelines run directly on the backend.
            </p>
          </div>
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 hover:bg-teal-500 px-6 py-3 text-base font-semibold text-white min-h-12"
          >
            <span>Launch Application</span>
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Link>
        </section>
      </main>
    </div>
  );
};
