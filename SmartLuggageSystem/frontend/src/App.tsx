import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AccessibilityProvider } from './context/AccessibilityContext';
import { AppLayout } from './layouts/AppLayout';
import { LandingPage } from './pages/LandingPage';
import { DashboardPage } from './pages/DashboardPage';
import { RegisterLuggagePage } from './pages/RegisterLuggagePage';
import { LuggageManagementPage } from './pages/LuggageManagementPage';
import { DetectionPage } from './pages/DetectionPage';
import { IdentificationPage } from './pages/IdentificationPage';
import { TrackingPage } from './pages/TrackingPage';
import { AudioGuidancePage } from './pages/AudioGuidancePage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';

export const App: React.FC = () => {
  return (
    <AccessibilityProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/register" element={<RegisterLuggagePage />} />
            <Route path="/luggage" element={<LuggageManagementPage />} />
            <Route path="/detection" element={<DetectionPage />} />
            <Route path="/identification" element={<IdentificationPage />} />
            <Route path="/tracking" element={<TrackingPage />} />
            <Route path="/audio" element={<AudioGuidancePage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AccessibilityProvider>
  );
};

export default App;
