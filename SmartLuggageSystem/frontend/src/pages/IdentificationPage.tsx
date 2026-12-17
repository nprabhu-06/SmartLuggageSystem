import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Fingerprint, GitCompare, Upload } from 'lucide-react';
import { apiClient, extractApiError } from '../services/api';
import { IdentificationResult } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';
import { useAccessibility } from '../context/AccessibilityContext';

interface SiameseResult {
  embedding_dim: number;
  euclidean_distance: number;
  cosine_similarity: number;
  distance_threshold: number;
  is_same_luggage: boolean;
  verdict: string;
}

export const IdentificationPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const cropParam = searchParams.get('crop');
  const { announce } = useAccessibility();

  const [queryFile, setQueryFile] = useState<File | null>(null);
  const [queryPreview, setQueryPreview] = useState<string | null>(
    cropParam ? `/api/storage/crops/${encodeURIComponent(cropParam)}` : null
  );
  const [useMultimodal, setUseMultimodal] = useState(true);
  const [material, setMaterial] = useState('');
  const [surface, setSurface] = useState('');
  const [handleType, setHandleType] = useState('');
  const [wheels, setWheels] = useState('');
  const [shape, setShape] = useState('');
  const [strap, setStrap] = useState('');

  const [result, setResult] = useState<IdentificationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Siamese Pair Comparison
  const [sFile1, setSFile1] = useState<File | null>(null);
  const [sFile2, setSFile2] = useState<File | null>(null);
  const [siameseRes, setSiameseRes] = useState<SiameseResult | null>(null);
  const [siameseLoading, setSiameseLoading] = useState(false);

  useEffect(() => {
    if (cropParam) {
      setQueryPreview(`/api/storage/crops/${encodeURIComponent(cropParam)}`);
    }
  }, [cropParam]);

  const runIdentification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryFile && !cropParam) {
      setError('Upload a suitcase image or select a detected crop first.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const fd = new FormData();
      if (queryFile) fd.append('file', queryFile);
      else if (cropParam) fd.append('crop_filename', cropParam);
      fd.append('use_multimodal', String(useMultimodal));

      const tac: Record<string, unknown> = {};
      if (material) tac.material = material;
      if (surface) tac.surface = surface;
      if (handleType) tac.handle_type = handleType;
      if (wheels !== '') tac.wheels = Number(wheels);
      if (shape) tac.shape = shape;
      if (strap) tac.strap = strap;
      if (Object.keys(tac).length > 0) {
        fd.append('tactile_json', JSON.stringify(tac));
      }

      const res = await apiClient.post<IdentificationResult>('/api/identification/predict', fd);
      setResult(res.data);

      if (res.data.status === 'IDENTIFIED') {
        announce(`Suitcase identified as ${res.data.predicted_luggage_id} with similarity ${res.data.final_similarity}.`);
      } else if (res.data.status === 'UNCERTAIN') {
        announce('Suitcase identification is uncertain. Please verify tactile descriptors or upload another view.');
      } else {
        announce('An unidentified suitcase was detected. No registered match met threshold.');
      }
    } catch (err) {
      setError(extractApiError(err, 'Identification failed.'));
    } finally {
      setLoading(false);
    }
  };

  const runSiameseCompare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sFile1 || !sFile2) return;
    setSiameseLoading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file1', sFile1);
      fd.append('file2', sFile2);
      const res = await apiClient.post<SiameseResult>('/api/identification/siamese-compare', fd);
      setSiameseRes(res.data);
      announce(`Siamese verification verdict: ${res.data.verdict}. Distance ${res.data.euclidean_distance}.`);
    } catch (err) {
      setError(extractApiError(err, 'Siamese comparison failed.'));
    } finally {
      setSiameseLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#0B192C]">Luggage Identification</h1>
        <p className="text-sm text-slate-600 hc-muted">
          Match a suitcase image or detected crop against registered multimodal embeddings with UNKNOWN and UNCERTAIN safeguards.
        </p>
      </div>

      {error && <div role="alert" className="rounded-lg border border-red-400 bg-red-50 p-4 text-sm text-red-900">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={runIdentification} className="lg:col-span-5 hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Fingerprint className="h-5 w-5 text-teal-700" aria-hidden="true" />
            Query Input
          </h2>

          <div>
            <label className="inline-flex items-center gap-2 rounded-lg bg-[#0B192C] hover:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white cursor-pointer min-h-11">
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>{queryFile ? 'Change Query Image' : 'Upload Query Image'}</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setQueryFile(f);
                    setQueryPreview(URL.createObjectURL(f));
                  }
                }}
              />
            </label>
            {cropParam && !queryFile && (
              <p className="text-xs text-teal-800 font-medium mt-2">Using detected crop: {cropParam}</p>
            )}
          </div>

          {queryPreview && (
            <img src={queryPreview} alt="Query suitcase preview" className="w-full h-48 object-contain rounded-lg border bg-slate-50" />
          )}

          <div className="border-t border-slate-200 pt-3 space-y-3">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={useMultimodal}
                onChange={(e) => setUseMultimodal(e.target.checked)}
              />
              Include Optional Tactile Attributes (Multimodal Fusion)
            </label>

            {useMultimodal && (
              <div className="grid grid-cols-2 gap-2.5 text-sm">
                <select aria-label="Material" value={material} onChange={(e) => setMaterial(e.target.value)} className="rounded border border-slate-300 px-2.5 py-2 bg-white">
                  <option value="">Material (optional)</option>
                  <option value="fabric">Fabric</option>
                  <option value="leather">Leather</option>
                  <option value="plastic">Plastic</option>
                </select>
                <select aria-label="Surface" value={surface} onChange={(e) => setSurface(e.target.value)} className="rounded border border-slate-300 px-2.5 py-2 bg-white">
                  <option value="">Surface (optional)</option>
                  <option value="smooth">Smooth</option>
                  <option value="rough">Rough</option>
                </select>
                <select aria-label="Handle Type" value={handleType} onChange={(e) => setHandleType(e.target.value)} className="rounded border border-slate-300 px-2.5 py-2 bg-white">
                  <option value="">Handle (optional)</option>
                  <option value="telescopic">Telescopic</option>
                  <option value="soft">Soft</option>
                  <option value="rigid">Rigid</option>
                </select>
                <input type="number" min={0} max={12} value={wheels} onChange={(e) => setWheels(e.target.value)} placeholder="Wheels (e.g. 4)" aria-label="Wheels" className="rounded border border-slate-300 px-2.5 py-2" />
                <select aria-label="Shape" value={shape} onChange={(e) => setShape(e.target.value)} className="rounded border border-slate-300 px-2.5 py-2 bg-white">
                  <option value="">Shape (optional)</option>
                  <option value="rectangular">Rectangular</option>
                  <option value="curved">Curved</option>
                </select>
                <select aria-label="Strap" value={strap} onChange={(e) => setStrap(e.target.value)} className="rounded border border-slate-300 px-2.5 py-2 bg-white">
                  <option value="">Strap (optional)</option>
                  <option value="yes">Strap: Yes</option>
                  <option value="no">Strap: No</option>
                </select>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-teal-700 hover:bg-teal-600 disabled:opacity-60 px-5 py-3 text-base font-semibold text-white min-h-12"
          >
            {loading ? 'Comparing Embeddings...' : 'Identify Luggage'}
          </button>
        </form>

        {/* Identification Result */}
        <div className="lg:col-span-7 hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h2 className="text-lg font-bold">Identification Result</h2>
          {result ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg p-4">
                <div>
                  <p className="text-xs uppercase font-semibold text-slate-500">Predicted Identity</p>
                  <p className="text-2xl font-bold text-[#0B192C]">{result.predicted_luggage_id}</p>
                  <p className="text-xs text-slate-600">
                    Method: {result.matching_method} · Best candidate: {result.best_candidate_id || 'None'}
                  </p>
                </div>
                <StatusBadge status={result.status} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="border border-slate-200 rounded-lg p-3">
                  <p className="text-xs text-slate-500">Visual Similarity</p>
                  <p className="text-xl font-bold">{result.visual_similarity.toFixed(4)}</p>
                </div>
                <div className="border border-slate-200 rounded-lg p-3">
                  <p className="text-xs text-slate-500">Tactile Similarity</p>
                  <p className="text-xl font-bold">
                    {result.tactile_similarity !== null ? result.tactile_similarity.toFixed(4) : 'Not supplied'}
                  </p>
                </div>
                <div className="border border-slate-200 rounded-lg p-3">
                  <p className="text-xs text-slate-500">Multimodal Score</p>
                  <p className="text-xl font-bold text-teal-800">{result.final_similarity.toFixed(4)}</p>
                </div>
              </div>
              <p className="text-xs text-slate-500">
                Note: Scores represent uncalibrated cosine / weighted similarity metrics (not statistical probabilities).
              </p>

              <div>
                <h3 className="text-sm font-bold mb-2">Top Candidate Rankings</h3>
                <div className="space-y-1.5">
                  {result.candidates.map((c) => (
                    <div key={c.luggage_id} className="flex items-center justify-between text-xs border border-slate-200 rounded px-3 py-2">
                      <span className="font-semibold">{c.luggage_id}</span>
                      <span>
                        Vis: {c.visual_similarity.toFixed(4)}
                        {c.tactile_similarity !== null ? ` · Tac: ${c.tactile_similarity.toFixed(4)}` : ''} · Final:{' '}
                        <strong>{c.final_similarity.toFixed(4)}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {result.matched_luggage?.images && result.matched_luggage.images.length > 0 && (
                <div>
                  <h3 className="text-sm font-bold mb-2">Matching Registered Photos</h3>
                  <div className="grid grid-cols-3 gap-2">
                    {result.matched_luggage.images.map((im) => (
                      <img key={im.image_id} src={im.url} alt={`${result.predicted_luggage_id} registered`} className="h-24 w-full object-cover rounded border" />
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-600 hc-muted">
              Submit a query image or crop to compute visual &amp; multimodal similarity scores.
            </p>
          )}
        </div>
      </div>

      {/* Siamese Pair Verification */}
      <section className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <GitCompare className="h-5 w-5 text-teal-700" aria-hidden="true" />
          Siamese ResNet50 Pair Verification (Module 3)
        </h2>
        <p className="text-xs text-slate-600 hc-muted">
          Directly compare two suitcase photos using the trained 256-D SiameseResNet50 checkpoint (`siamese_best.pth`).
        </p>
        <form onSubmit={runSiameseCompare} className="flex flex-wrap items-center gap-4">
          <input type="file" accept="image/*" required aria-label="First luggage image" onChange={(e) => setSFile1(e.target.files?.[0] || null)} className="text-sm" />
          <input type="file" accept="image/*" required aria-label="Second luggage image" onChange={(e) => setSFile2(e.target.files?.[0] || null)} className="text-sm" />
          <button
            type="submit"
            disabled={siameseLoading || !sFile1 || !sFile2}
            className="rounded-lg bg-[#0B192C] hover:bg-slate-800 disabled:opacity-50 px-5 py-2.5 text-sm font-semibold text-white min-h-11"
          >
            {siameseLoading ? 'Comparing...' : 'Verify Pair'}
          </button>
        </form>
        {siameseRes && (
          <div className="flex flex-wrap items-center gap-6 bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm">
            <StatusBadge status={siameseRes.verdict} />
            <span>Euclidean Distance: <strong>{siameseRes.euclidean_distance}</strong> (threshold &lt; {siameseRes.distance_threshold})</span>
            <span>Cosine Similarity: <strong>{siameseRes.cosine_similarity}</strong></span>
          </div>
        )}
      </section>
    </div>
  );
};
