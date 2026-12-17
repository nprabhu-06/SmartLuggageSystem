import React, { useEffect, useState } from 'react';
import { Edit3, ImagePlus, RefreshCw, Search, Sparkles, Trash2 } from 'lucide-react';
import { apiClient, extractApiError } from '../services/api';
import { LuggageItem } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';
import { useAccessibility } from '../context/AccessibilityContext';

export const LuggageManagementPage: React.FC = () => {
  const { announce } = useAccessibility();
  const [items, setItems] = useState<LuggageItem[]>([]);
  const [search, setSearch] = useState('');
  const [materialFilter, setMaterialFilter] = useState('');
  const [selected, setSelected] = useState<LuggageItem | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingDesc, setEditingDesc] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadLuggage = async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string> = {};
      if (search.trim()) params.search = search.trim();
      if (materialFilter) params.material = materialFilter;
      const res = await apiClient.get<{ items: LuggageItem[] }>('/api/luggage', { params });
      setItems(res.data.items);
      if (selected) {
        const refreshed = res.data.items.find((i) => i.luggage_id === selected.luggage_id) || null;
        setSelected(refreshed);
      }
    } catch (err) {
      setError(extractApiError(err, 'Failed to load luggage list.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLuggage();
  }, [materialFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadLuggage();
  };

  const selectItem = (item: LuggageItem) => {
    setSelected(item);
    setEditingName(item.name);
    setEditingDesc(item.description || '');
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setBusyMsg('Updating luggage details...');
    try {
      const res = await apiClient.put<LuggageItem>(`/api/luggage/${selected.luggage_id}`, {
        name: editingName,
        description: editingDesc,
      });
      setSelected(res.data);
      await loadLuggage();
      announce(`Updated ${selected.luggage_id}.`);
    } catch (err) {
      setError(extractApiError(err, 'Failed to update luggage.'));
    } finally {
      setBusyMsg(null);
    }
  };

  const handleExtractFeatures = async (luggageId: string) => {
    setBusyMsg('Re-extracting multimodal features...');
    try {
      await apiClient.post(`/api/luggage/${luggageId}/extract-features`);
      await loadLuggage();
      announce(`Features re-extracted for ${luggageId}.`);
    } catch (err) {
      setError(extractApiError(err, 'Feature extraction failed.'));
    } finally {
      setBusyMsg(null);
    }
  };

  const handleAddImages = async (luggageId: string, files: FileList | null) => {
    if (!files || !files.length) return;
    setBusyMsg('Uploading images and updating embeddings...');
    try {
      const fd = new FormData();
      fd.append('view_type', 'additional');
      Array.from(files).forEach((f) => fd.append('files', f));
      await apiClient.post(`/api/luggage/${luggageId}/images`, fd);
      await loadLuggage();
      announce(`Added ${files.length} image(s) to ${luggageId}.`);
    } catch (err) {
      setError(extractApiError(err, 'Failed to upload image.'));
    } finally {
      setBusyMsg(null);
    }
  };

  const handleDeleteImage = async (luggageId: string, imageId: string) => {
    setBusyMsg('Removing image and recomputing embeddings...');
    try {
      await apiClient.delete(`/api/luggage/${luggageId}/images/${imageId}`);
      await loadLuggage();
    } catch (err) {
      setError(extractApiError(err, 'Failed to remove image.'));
    } finally {
      setBusyMsg(null);
    }
  };

  const handleDeleteLuggage = async (luggageId: string) => {
    setBusyMsg(`Deleting ${luggageId}...`);
    try {
      await apiClient.delete(`/api/luggage/${luggageId}`);
      setConfirmDeleteId(null);
      setSelected(null);
      await loadLuggage();
      announce(`Deleted ${luggageId} from registry.`);
    } catch (err) {
      setError(extractApiError(err, 'Failed to delete luggage.'));
    } finally {
      setBusyMsg(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#0B192C]">Luggage Management</h1>
        <p className="text-sm text-slate-600 hc-muted">
          Search, inspect extracted embeddings &amp; tactile attributes, update photos, or delete registered luggage.
        </p>
      </div>

      {/* Search & Filters */}
      <form onSubmit={handleSearchSubmit} className="hc-surface bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap gap-3 items-center">
        <div className="flex-1 min-w-56 relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3.5" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Luggage ID or name..."
            aria-label="Search by Luggage ID or name"
            className="w-full rounded-lg border border-slate-300 pl-9 pr-4 py-2.5 text-sm"
          />
        </div>
        <select
          aria-label="Filter by material"
          value={materialFilter}
          onChange={(e) => setMaterialFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white"
        >
          <option value="">All Materials</option>
          <option value="fabric">Fabric</option>
          <option value="leather">Leather</option>
          <option value="plastic">Plastic</option>
        </select>
        <button type="submit" className="rounded-lg bg-[#0B192C] hover:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white min-h-11">
          Search
        </button>
        <button type="button" onClick={loadLuggage} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-semibold hover:bg-slate-100 min-h-11">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-label="Refresh" />
        </button>
      </form>

      {error && <div role="alert" className="rounded-lg border border-red-400 bg-red-50 p-4 text-sm text-red-900">{error}</div>}
      {busyMsg && <div role="status" className="rounded-lg border border-blue-300 bg-blue-50 p-3 text-sm font-medium text-blue-900">{busyMsg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* List */}
        <div className="lg:col-span-5 space-y-3">
          {items.map((item) => (
            <button
              key={item.luggage_id}
              type="button"
              onClick={() => selectItem(item)}
              className={`w-full text-left hc-surface bg-white border rounded-xl p-4 transition-colors ${
                selected?.luggage_id === item.luggage_id ? 'border-teal-700 ring-2 ring-teal-600' : 'border-slate-200 hover:border-slate-400'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-base">{item.luggage_id}</span>
                <StatusBadge status={item.feature_status.toUpperCase()} />
              </div>
              <p className="text-sm font-medium mt-1">{item.name}</p>
              <p className="text-xs text-slate-600 hc-muted mt-1">
                {item.attributes?.material || 'Material N/A'} · {item.attributes?.surface || 'Surface N/A'} · {item.features_summary.embedding_count} embeddings
              </p>
            </button>
          ))}
          {!loading && items.length === 0 && (
            <p className="text-sm text-slate-600 hc-muted">No matching luggage records found.</p>
          )}
        </div>

        {/* Details Panel */}
        <div className="lg:col-span-7">
          {selected ? (
            <div className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold">{selected.luggage_id}</h2>
                  <p className="text-xs text-slate-500">Source: {selected.source}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleExtractFeatures(selected.luggage_id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-600 px-3 py-2 text-xs font-semibold text-white min-h-10"
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    Re-extract Features
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(selected.luggage_id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-400 bg-red-50 hover:bg-red-100 px-3 py-2 text-xs font-semibold text-red-800 min-h-10"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Delete
                  </button>
                </div>
              </div>

              {confirmDeleteId === selected.luggage_id && (
                <div role="alertdialog" aria-label="Confirm luggage deletion" className="border border-red-400 bg-red-50 rounded-lg p-4 space-y-3">
                  <p className="text-sm font-semibold text-red-900">
                    Permanently delete {selected.luggage_id} and its stored images/features?
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleDeleteLuggage(selected.luggage_id)}
                      className="rounded-lg bg-red-700 hover:bg-red-600 px-4 py-2 text-xs font-semibold text-white"
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Update Metadata */}
              <form onSubmit={handleUpdate} className="space-y-3 border-t border-slate-200 pt-4">
                <h3 className="text-sm font-bold flex items-center gap-1.5">
                  <Edit3 className="h-4 w-4 text-teal-700" aria-hidden="true" />
                  Edit Registration Info
                </h3>
                <input
                  type="text"
                  value={editingName}
                  onChange={(e) => setEditingName(e.target.value)}
                  aria-label="Luggage name"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <textarea
                  rows={2}
                  value={editingDesc}
                  onChange={(e) => setEditingDesc(e.target.value)}
                  aria-label="Luggage description"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button type="submit" className="rounded-lg bg-[#0B192C] hover:bg-slate-800 px-4 py-2 text-xs font-semibold text-white">
                  Save Changes
                </button>
              </form>

              {/* Extracted Features & Tactile Attributes */}
              <div className="border-t border-slate-200 pt-4 space-y-2">
                <h3 className="text-sm font-bold">Extracted Multimodal Features</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  <div className="bg-slate-50 border border-slate-200 rounded p-2">
                    <span className="text-slate-500 block">Embeddings</span>
                    <span className="font-semibold">{selected.features_summary.embedding_count} × {selected.features_summary.embedding_dim}D</span>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded p-2">
                    <span className="text-slate-500 block">Material / Surface</span>
                    <span className="font-semibold">{selected.attributes?.material || 'N/A'} / {selected.attributes?.surface || 'N/A'}</span>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded p-2">
                    <span className="text-slate-500 block">Handle / Wheels</span>
                    <span className="font-semibold">{selected.attributes?.handle_type || 'N/A'} · {selected.attributes?.wheels ?? 'N/A'}</span>
                  </div>
                </div>
                {selected.features_summary.tactile_encoded && (
                  <p className="text-xs font-mono bg-slate-100 p-2 rounded overflow-x-auto">
                    Tactile Vector (12D): [{selected.features_summary.tactile_encoded.join(', ')}]
                  </p>
                )}
              </div>

              {/* Uploaded Images */}
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold">Stored Registration Photos ({selected.images.length})</h3>
                  <label className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer">
                    <ImagePlus className="h-4 w-4" aria-hidden="true" />
                    Add Photos
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="sr-only"
                      onChange={(e) => handleAddImages(selected.luggage_id, e.target.files)}
                    />
                  </label>
                </div>
                {selected.images.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {selected.images.map((img) => (
                      <div key={img.image_id} className="border border-slate-200 rounded-lg p-2 space-y-1.5">
                        <img src={img.url} alt={`${selected.luggage_id} ${img.view_type}`} className="w-full h-28 object-cover rounded" />
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium uppercase">{img.view_type}</span>
                          <button
                            type="button"
                            onClick={() => handleDeleteImage(selected.luggage_id, img.image_id)}
                            aria-label="Delete photo"
                            className="text-red-700 hover:underline"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-600 hc-muted">
                    No raw image files uploaded locally (pre-extracted embeddings are stored in MongoDB). Upload photos above to add visual previews.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="hc-surface bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600 hc-muted">
              Select a luggage item on the left to inspect its extracted features, images, and metadata.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
