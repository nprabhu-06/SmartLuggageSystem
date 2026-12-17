import React from 'react';
import { AlertTriangle, CheckCircle2, HelpCircle, XCircle } from 'lucide-react';

interface StatusBadgeProps {
  status: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status }) => {
  const norm = status.toUpperCase();
  if (norm === 'IDENTIFIED' || norm === 'KNOWN' || norm === 'EXTRACTED' || norm === 'MATCH' || norm === 'OPERATIONAL' || norm === 'LOADED') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-700 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{status}</span>
      </span>
    );
  }
  if (norm === 'UNCERTAIN' || norm === 'PENDING' || norm === 'DEGRADED') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-700 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{status}</span>
      </span>
    );
  }
  if (norm === 'UNKNOWN' || norm === 'DIFFERENT' || norm === 'UNAVAILABLE' || norm === 'ERROR') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-red-700 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-800">
        <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{status}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-400 bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-800">
      <HelpCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
};
