import React, { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Activity,
  Briefcase,
  Camera,
  Contrast,
  FileBarChart2,
  Fingerprint,
  Home,
  LayoutDashboard,
  Menu,
  PlusCircle,
  Radio,
  RotateCcw,
  Settings,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAccessibility } from '../context/AccessibilityContext';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, simplified: true },
  { to: '/register', label: 'Register Luggage', icon: PlusCircle, simplified: true },
  { to: '/luggage', label: 'Luggage Registry', icon: Briefcase, simplified: true },
  { to: '/detection', label: 'Live Detection', icon: Camera, simplified: true },
  { to: '/identification', label: 'Identification', icon: Fingerprint, simplified: true },
  { to: '/tracking', label: 'Tracking', icon: Radio, simplified: true },
  { to: '/audio', label: 'Audio Guidance', icon: Volume2, simplified: true },
  { to: '/reports', label: 'Reports & History', icon: FileBarChart2, simplified: false },
  { to: '/settings', label: 'Settings', icon: Settings, simplified: true },
];

export const AppLayout: React.FC = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const {
    highContrast,
    simplifiedUi,
    audioMuted,
    latestSpokenText,
    setHighContrast,
    setSimplifiedUi,
    setAudioMuted,
    repeatLatest,
  } = useAccessibility();

  const visibleNav = simplifiedUi ? NAV_ITEMS.filter((n) => n.simplified) : NAV_ITEMS;

  return (
    <div className={`min-h-screen flex flex-col lg:flex-row ${highContrast ? 'bg-black text-white' : 'bg-slate-100 text-slate-900'}`}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-teal-700 focus:px-4 focus:py-2 focus:text-white focus:font-semibold"
      >
        Skip to main content
      </a>

      {/* Mobile Top Bar */}
      <header className="lg:hidden flex items-center justify-between bg-[#0B192C] text-white px-4 py-3 border-b border-slate-700">
        <div className="flex items-center gap-2">
          <Activity className="h-6 w-6 text-teal-400" aria-hidden="true" />
          <span className="font-bold text-base">Smart Luggage</span>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen((o) => !o)}
          aria-label={sidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={sidebarOpen}
          className="inline-flex items-center justify-center rounded-md p-2 text-white hover:bg-slate-800 min-h-11 min-w-11"
        >
          {sidebarOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </header>

      {/* Sidebar */}
      <aside
        aria-label="Primary Navigation"
        className={`${
          sidebarOpen ? 'block' : 'hidden'
        } lg:block w-full lg:w-72 shrink-0 bg-[#0B192C] text-white flex flex-col justify-between border-r border-slate-800`}
      >
        <div>
          <div className="hidden lg:flex items-center gap-3 px-6 py-5 border-b border-slate-800">
            <div className="h-10 w-10 rounded-lg bg-teal-600 flex items-center justify-center">
              <Activity className="h-6 w-6 text-white" aria-hidden="true" />
            </div>
            <div>
              <p className="font-bold text-base leading-tight">Smart Luggage</p>
              <p className="text-xs text-slate-300">Accessible Verification</p>
            </div>
          </div>

          <nav className="p-4 space-y-1.5">
            <NavLink
              to="/"
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-200 hover:bg-slate-800 hover:text-white'
                }`
              }
            >
              <Home className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>Landing Home</span>
            </NavLink>

            {visibleNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setSidebarOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-200 hover:bg-slate-800 hover:text-white'
                    }`
                  }
                >
                  <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Quick Accessibility Controls */}
        <div className="p-4 border-t border-slate-800 space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Quick Accessibility
          </p>
          <button
            type="button"
            onClick={() => setHighContrast(!highContrast)}
            aria-pressed={highContrast}
            className="w-full flex items-center justify-between rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2.5 text-sm font-medium text-white min-h-11"
          >
            <span className="flex items-center gap-2">
              <Contrast className="h-4 w-4 text-teal-400" aria-hidden="true" />
              High Contrast
            </span>
            <span className="text-xs font-bold">{highContrast ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSimplifiedUi(!simplifiedUi)}
            aria-pressed={simplifiedUi}
            className="w-full flex items-center justify-between rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2.5 text-sm font-medium text-white min-h-11"
          >
            <span>Simplified Mode</span>
            <span className="text-xs font-bold">{simplifiedUi ? 'ON' : 'OFF'}</span>
          </button>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setAudioMuted(!audioMuted)}
              aria-pressed={audioMuted}
              aria-label={audioMuted ? 'Unmute audio guidance' : 'Mute audio guidance'}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2.5 text-sm font-medium text-white min-h-11"
            >
              {audioMuted ? <VolumeX className="h-4 w-4 text-red-400" /> : <Volume2 className="h-4 w-4 text-teal-400" />}
              <span>{audioMuted ? 'Muted' : 'Audio On'}</span>
            </button>
            <button
              type="button"
              onClick={repeatLatest}
              aria-label="Repeat latest audio guidance instruction"
              className="flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-600 px-3 py-2.5 text-sm font-semibold text-white min-h-11"
              title="Repeat latest instruction"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Repeat</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <div className="hc-surface bg-white border-b border-slate-200 px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm">
            <Volume2 className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
            <span className="font-semibold">Latest Guidance:</span>
            <span className="hc-muted text-slate-700">{latestSpokenText}</span>
          </div>
          <button
            type="button"
            onClick={repeatLatest}
            className="inline-flex items-center gap-1.5 rounded-md border border-teal-700 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 min-h-9"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Repeat Instruction
          </button>
        </div>

        <main id="main-content" className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
