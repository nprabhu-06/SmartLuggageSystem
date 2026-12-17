export interface TactileAttributes {
  color?: string | null;
  brand?: string | null;
  material?: string | null;
  texture?: string | null;
  surface?: string | null;
  handle_type?: string | null;
  handle_texture?: string | null;
  wheels?: number | null;
  wheel_type?: string | null;
  shape?: string | null;
  strap?: string | null;
  distinctive_features?: string | null;
}

export interface LuggageImage {
  image_id: string;
  luggage_id: string;
  filename: string;
  original_name?: string;
  view_type: string;
  size_bytes: number;
  url: string;
  created_at: string;
}

export interface LuggageItem {
  luggage_id: string;
  name: string;
  description: string;
  attributes: TactileAttributes;
  image_count: number;
  source: string;
  feature_status: 'extracted' | 'pending' | string;
  created_at: string;
  updated_at: string;
  images: LuggageImage[];
  features_summary: {
    embedding_count: number;
    embedding_dim: number;
    has_representative_embedding: boolean;
    has_tactile_encoding: boolean;
    tactile_encoded?: number[] | null;
    updated_at?: string | null;
  };
}

export interface SystemStatus {
  status: string;
  environment: string;
  database: {
    connected: boolean;
    mode: string;
  };
  models: {
    feature_extractor: { name: string; loaded: boolean; encoder_loaded: boolean; embedding_dim: number; device: string };
    siamese_network: { name: string; loaded: boolean; embedding_dim: number; distance_threshold: number; device: string };
    object_detector: { name: string; loaded: boolean; target_classes: string[] };
    tracker: { name: string; available: boolean };
    audio_guidance: { name: string; available: boolean };
  };
  counts: {
    registered_luggage: number;
    active_detection_sessions: number;
    active_tracking_sessions: number;
    identified_count: number;
    unknown_count: number;
    uncertain_count: number;
    audio_events_count: number;
  };
  timestamp: string;
}

export interface DetectionBox {
  detection_index: number;
  bbox: [number, number, number, number];
  confidence: number;
  class_id: number;
  class_label: string;
  center: [number, number];
  normalized_cx: number;
  position: 'LEFT' | 'CENTER' | 'RIGHT';
  relative_area: number;
  crop_filename?: string | null;
  crop_url?: string | null;
  predicted_luggage_id?: string | null;
  identification_status?: 'IDENTIFIED' | 'UNKNOWN' | 'UNCERTAIN' | string;
  similarity?: number | null;
  is_registered?: boolean;
}

export interface GuidanceCue {
  timestamp_sec: number;
  frame_index: number;
  event_type: string;
  luggage_id?: string | null;
  position?: string | null;
  direction?: string | null;
  message: string;
  audio_url?: string | null;
  trigger_reason?: string;
}

export interface IdentificationResult {
  identification_id: string;
  source: string;
  predicted_luggage_id: string;
  best_candidate_id: string | null;
  status: 'IDENTIFIED' | 'UNKNOWN' | 'UNCERTAIN';
  visual_similarity: number;
  tactile_similarity: number | null;
  final_similarity: number;
  matching_method: string;
  score_type: string;
  candidates: Array<{
    luggage_id: string;
    visual_similarity: number;
    tactile_similarity: number | null;
    final_similarity: number;
  }>;
  matched_luggage?: LuggageItem | null;
  created_at: string;
}

export interface TrackItem {
  track_id: number;
  track_label: string;
  registered_luggage_id: string | null;
  identification_status: string;
  similarity: number;
  is_registered_luggage?: boolean;
  is_target_luggage: boolean;
  class_label: string;
  confidence: number;
  bbox: [number, number, number, number];
  position: 'LEFT' | 'CENTER' | 'RIGHT';
  normalized_cx: number;
  direction: string;
}

export interface AudioEventItem {
  audio_event_id: string;
  event_type: string;
  luggage_id?: string | null;
  position?: string | null;
  direction?: string | null;
  message: string;
  priority: string;
  announced: boolean;
  trigger_reason: string;
  engine_used: string;
  audio_url?: string | null;
  format?: string | null;
  created_at: string;
}

export interface RuntimeSettings {
  identification: {
    unknown_threshold: number;
    uncertainty_margin: number;
    aggregation: string;
    weights: { visual: number; tactile: number };
  };
  detection: {
    confidence_threshold: number;
    target_classes: string[];
  };
  audio: {
    enabled: boolean;
    volume: number;
    cooldown_seconds: number;
    tts_engine: string;
  };
  accessibility: {
    high_contrast: boolean;
    simplified_ui: boolean;
    spoken_feedback: boolean;
  };
}
