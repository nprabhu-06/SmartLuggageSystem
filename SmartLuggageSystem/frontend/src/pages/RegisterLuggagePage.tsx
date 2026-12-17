import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, ImagePlus, Trash2, Upload } from 'lucide-react';
import { apiClient, extractApiError } from '../services/api';
import { useAccessibility } from '../context/AccessibilityContext';

interface PendingImage {
  id: string;
  file: File;
  previewUrl: string;
  viewType: string;
}

const VIEW_OPTIONS = ['front', 'back', 'left', 'right', 'top', 'additional'];

export const RegisterLuggagePage: React.FC = () => {
  const navigate = useNavigate();
  const { announce } = useAccessibility();

  const [luggageId, setLuggageId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('');
  const [brand, setBrand] = useState('');
  const [material, setMaterial] = useState('');
  const [surface, setSurface] = useState('');
  const [handleType, setHandleType] = useState('');
  const [handleTexture, setHandleTexture] = useState('');
  const [wheels, setWheels] = useState('');
  const [wheelType, setWheelType] = useState('');
  const [shape, setShape] = useState('');
  const [strap, setStrap] = useState('');
  const [distinctiveFeatures, setDistinctiveFeatures] = useState('');

  const [images, setImages] = useState<PendingImage[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleFileAdd = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    const next: PendingImage[] = files.map((file, idx) => ({
      id: `${Date.now()}_${idx}_${file.name}`,
      file,
      previewUrl: URL.createObjectURL(file),
      viewType: VIEW_OPTIONS[Math.min(images.length + idx, VIEW_OPTIONS.length - 1)],
    }));
    setImages((prev) => [...prev, ...next]);
    e.target.value = '';
  };

  const handleReplace = (id: string, file: File) => {
    setImages((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        URL.revokeObjectURL(item.previewUrl);
        return { ...item, file, previewUrl: URL.createObjectURL(file) };
      })
    );
  };

  const handleRemove = (id: string) => {
    setImages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);

    try {
      const attributes: Record<string, unknown> = {};
      if (color.trim()) attributes.color = color.trim();
      if (brand.trim()) attributes.brand = brand.trim();
      if (material) attributes.material = material;
      if (surface) {
        attributes.surface = surface;
        attributes.texture = surface;
      }
      if (handleType) attributes.handle_type = handleType;
      if (handleTexture.trim()) attributes.handle_texture = handleTexture.trim();
      if (wheels !== '') attributes.wheels = Number(wheels);
      if (wheelType.trim()) attributes.wheel_type = wheelType.trim();
      if (shape) attributes.shape = shape;
      if (strap) attributes.strap = strap;
      if (distinctiveFeatures.trim()) attributes.distinctive_features = distinctiveFeatures.trim();

      const fd = new FormData();
      fd.append('luggage_id', luggageId.trim());
      fd.append('name', name.trim());
      fd.append('description', description.trim());
      fd.append('attributes_json', JSON.stringify(attributes));
      fd.append('views_json', JSON.stringify(images.map((i) => i.viewType)));
      images.forEach((img) => fd.append('files', img.file));

      const res = await apiClient.post('/api/luggage/register', fd);
      const msg = `Luggage ${res.data.luggage_id} registered with ${res.data.features_summary.embedding_count} visual embeddings.`;
      setSuccessMsg(msg);
      announce(msg);
      setTimeout(() => navigate('/luggage'), 900);
    } catch (err) {
      const errText = extractApiError(err, 'Failed to register luggage.');
      setError(errText);
      announce(`Registration error: ${errText}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#0B192C]">Register Luggage</h1>
        <p className="text-sm text-slate-600 hc-muted">
          Upload multi-angle photos and enter physical tactile descriptors. Missing attributes are never guessed automatically.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <section className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-bold">1. Basic Identity</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="luggage-id" className="block text-sm font-semibold mb-1">
                Luggage ID <span className="text-red-700">*</span>
              </label>
              <input
                id="luggage-id"
                type="text"
                required
                pattern="[A-Za-z0-9_-]{2,64}"
                value={luggageId}
                onChange={(e) => setLuggageId(e.target.value)}
                placeholder="e.g. BAG008 or suitcase_008"
                className="w-full rounded-lg border border-slate-300 px-4 py-2.5 text-base"
              />
              <p className="text-xs text-slate-500 mt-1">2–64 alphanumeric, underscore, or hyphen characters.</p>
            </div>
            <div>
              <label htmlFor="luggage-name" className="block text-sm font-semibold mb-1">
                Luggage Name <span className="text-red-700">*</span>
              </label>
              <input
                id="luggage-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Navy Hardshell Cabin Bag"
                className="w-full rounded-lg border border-slate-300 px-4 py-2.5 text-base"
              />
            </div>
          </div>
          <div>
            <label htmlFor="luggage-desc" className="block text-sm font-semibold mb-1">
              Description
            </label>
            <textarea
              id="luggage-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional notes, stickers, tags, or travel details"
              className="w-full rounded-lg border border-slate-300 px-4 py-2.5 text-base"
            />
          </div>
        </section>

        <section className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-bold">2. Tactile &amp; Physical Attributes</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label htmlFor="attr-color" className="block text-sm font-semibold mb-1">Color</label>
              <input id="attr-color" type="text" value={color} onChange={(e) => setColor(e.target.value)} placeholder="e.g. Black" className="w-full rounded-lg border border-slate-300 px-3 py-2.5" />
            </div>
            <div>
              <label htmlFor="attr-brand" className="block text-sm font-semibold mb-1">Brand (if known)</label>
              <input id="attr-brand" type="text" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="e.g. Samsonite" className="w-full rounded-lg border border-slate-300 px-3 py-2.5" />
            </div>
            <div>
              <label htmlFor="attr-material" className="block text-sm font-semibold mb-1">Material</label>
              <select id="attr-material" value={material} onChange={(e) => setMaterial(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 bg-white">
                <option value="">Not specified</option>
                <option value="fabric">Fabric</option>
                <option value="leather">Leather</option>
                <option value="plastic">Plastic / Polycarbonate</option>
              </select>
            </div>
            <div>
              <label htmlFor="attr-surface" className="block text-sm font-semibold mb-1">Texture / Surface</label>
              <select id="attr-surface" value={surface} onChange={(e) => setSurface(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 bg-white">
                <option value="">Not specified</option>
                <option value="smooth">Smooth</option>
                <option value="rough">Rough / Textured</option>
              </select>
            </div>
            <div>
              <label htmlFor="attr-handle" className="block text-sm font-semibold mb-1">Handle Type</label>
              <select id="attr-handle" value={handleType} onChange={(e) => setHandleType(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 bg-white">
                <option value="">Not specified</option>
                <option value="telescopic">Telescopic</option>
                <option value="soft">Soft</option>
                <option value="rigid">Rigid</option>
              </select>
            </div>
            <div>
              <label htmlFor="attr-handle-tex" className="block text-sm font-semibold mb-1">Handle Texture</label>
              <input id="attr-handle-tex" type="text" value={handleTexture} onChange={(e) => setHandleTexture(e.target.value)} placeholder="e.g. Padded rubber" className="w-full rounded-lg border border-slate-300 px-3 py-2.5" />
            </div>
            <div>
              <label htmlFor="attr-wheels" className="block text-sm font-semibold mb-1">Number of Wheels</label>
              <input id="attr-wheels" type="number" min={0} max={12} value={wheels} onChange={(e) => setWheels(e.target.value)} placeholder="e.g. 4" className="w-full rounded-lg border border-slate-300 px-3 py-2.5" />
            </div>
            <div>
              <label htmlFor="attr-wheel-type" className="block text-sm font-semibold mb-1">Wheel Arrangement</label>
              <input id="attr-wheel-type" type="text" value={wheelType} onChange={(e) => setWheelType(e.target.value)} placeholder="e.g. Dual spinner 360" className="w-full rounded-lg border border-slate-300 px-3 py-2.5" />
            </div>
            <div>
              <label htmlFor="attr-shape" className="block text-sm font-semibold mb-1">Shape</label>
              <select id="attr-shape" value={shape} onChange={(e) => setShape(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 bg-white">
                <option value="">Not specified</option>
                <option value="rectangular">Rectangular</option>
                <option value="curved">Curved</option>
              </select>
            </div>
            <div>
              <label htmlFor="attr-strap" className="block text-sm font-semibold mb-1">External Strap</label>
              <select id="attr-strap" value={strap} onChange={(e) => setStrap(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 bg-white">
                <option value="">Not specified</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="attr-distinct" className="block text-sm font-semibold mb-1">Distinctive Physical Features</label>
              <input id="attr-distinct" type="text" value={distinctiveFeatures} onChange={(e) => setDistinctiveFeatures(e.target.value)} placeholder="e.g. Braided paracord handle wrap, tactile yellow tag" className="w-full rounded-lg border border-slate-300 px-3 py-2.5" />
            </div>
          </div>
        </section>

        <section className="hc-surface bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">3. Multi-View Luggage Images</h2>
              <p className="text-xs text-slate-600 hc-muted">Add front, back, left, right, top, or additional views for ResNet50 feature extraction.</p>
            </div>
            <label className="inline-flex items-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white cursor-pointer min-h-11">
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
              <span>Add Images</span>
              <input type="file" accept="image/*" multiple onChange={handleFileAdd} className="sr-only" />
            </label>
          </div>

          {images.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {images.map((item) => (
                <div key={item.id} className="border border-slate-200 rounded-lg p-3 space-y-2.5">
                  <img src={item.previewUrl} alt={`Luggage preview (${item.viewType} view)`} className="w-full h-44 object-cover rounded-md bg-slate-100" />
                  <div className="flex items-center justify-between gap-2">
                    <select
                      aria-label="Image view angle"
                      value={item.viewType}
                      onChange={(e) =>
                        setImages((prev) =>
                          prev.map((p) => (p.id === item.id ? { ...p, viewType: e.target.value } : p))
                        )
                      }
                      className="rounded border border-slate-300 px-2 py-1.5 text-xs font-medium bg-white"
                    >
                      {VIEW_OPTIONS.map((v) => (
                        <option key={v} value={v}>{v.toUpperCase()} VIEW</option>
                      ))}
                    </select>
                    <div className="flex items-center gap-1.5">
                      <label className="rounded border border-slate-300 px-2.5 py-1.5 text-xs font-semibold cursor-pointer hover:bg-slate-100">
                        Replace
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleReplace(item.id, f);
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => handleRemove(item.id)}
                        aria-label={`Remove ${item.file.name}`}
                        className="rounded border border-red-300 p-1.5 text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {error && (
          <div role="alert" className="rounded-lg border border-red-400 bg-red-50 p-4 text-sm font-medium text-red-900">
            {error}
          </div>
        )}
        {successMsg && (
          <div role="status" className="rounded-lg border border-emerald-400 bg-emerald-50 p-4 flex items-center gap-2 text-sm font-semibold text-emerald-900">
            <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            <span>{successMsg}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0B192C] hover:bg-slate-800 disabled:opacity-60 px-6 py-3.5 text-base font-semibold text-white min-h-12"
          >
            <Upload className="h-5 w-5" aria-hidden="true" />
            <span>{submitting ? 'Registering & Extracting Features...' : 'Register Luggage'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
