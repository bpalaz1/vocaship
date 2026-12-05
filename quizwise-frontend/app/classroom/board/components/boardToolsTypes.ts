export type BoardAudienceMode = "kids" | "adult";

export type BoardBackgroundType =
  | "none"
  | "blank_light"
  | "blank_dark"
  | "grid"
  | "handwriting";

export type BoardTemplateType =
  | "none"
  | "t_chart"
  | "venn"
  | "timeline"
  | "swot"
  | "agenda"
  | "case_study";

export type StickyNoteColor = "yellow" | "pink" | "blue" | "green";

export interface SpotlightState {
  active: boolean;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  w: number; // normalized 0..1
  h: number; // normalized 0..1
}

export interface StickyNoteItem {
  id: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  text: string;
  color: StickyNoteColor;
}

export interface ClozeMaskItem {
  id: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  w: number; // normalized 0..1
  h: number; // normalized 0..1
  revealed: boolean;
}

export type SvgStampCategory = "animals" | "fruits" | "weather" | "faces" | "rewards";

export type SvgStampId =
  | "cat"
  | "dog"
  | "bird"
  | "fish"
  | "apple"
  | "banana"
  | "orange"
  | "grape"
  | "sun"
  | "cloud"
  | "rain"
  | "rainbow"
  | "happy"
  | "sad"
  | "surprised"
  | "star"
  | "clap"
  | "trophy";

export interface StampItem {
  id: string;
  stampId: SvgStampId;
  x: number; // normalized 0..1 (center)
  y: number; // normalized 0..1 (center)
  matched?: boolean;
}

export interface WordLabelItem {
  id: string;
  word: string;
  targetStampId: SvgStampId;
  x: number; // normalized 0..1 (center)
  y: number; // normalized 0..1 (center)
  matched?: boolean;
}

export interface AnalogClockState {
  visible: boolean;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  hourAngle: number; // degrees 0..360
  minuteAngle: number; // degrees 0..360
  showDigital: boolean;
}

export interface CapturedTermItem {
  id: string;
  word: string;
  note?: string;
  pageNum: number;
  ts: number;
}

/**
 * Sayfa bazlı katman optimizasyonu:
 * Çok sayfalı PDF'lerde yalnızca aktif sayfanın (pageStateMap[currentPdfPage])
 * yapışkan not, maske, damga ve etiket katmanı render edilir.
 */
export interface PageLayerState {
  stickyNotes: StickyNoteItem[];
  clozeMasks: ClozeMaskItem[];
  stamps: StampItem[];
  wordLabels: WordLabelItem[];
}

export type PageStateMap = Record<number, PageLayerState>;

export const EMPTY_PAGE_LAYER_STATE: PageLayerState = {
  stickyNotes: [],
  clozeMasks: [],
  stamps: [],
  wordLabels: [],
};

export const DEFAULT_SPOTLIGHT_STATE: SpotlightState = {
  active: false,
  x: 0.25,
  y: 0.25,
  w: 0.5,
  h: 0.35,
};

export const DEFAULT_CLOCK_STATE: AnalogClockState = {
  visible: false,
  x: 0.72,
  y: 0.16,
  hourAngle: 300, // 10:00
  minuteAngle: 60, // :10
  showDigital: true,
};

export function createEmptyPageLayer(): PageLayerState {
  return {
    stickyNotes: [],
    clozeMasks: [],
    stamps: [],
    wordLabels: [],
  };
}

export function getPageLayer(map: PageStateMap, pageNum: number): PageLayerState {
  return map[pageNum] || EMPTY_PAGE_LAYER_STATE;
}

export function clockAnglesToDigital(hourAngle: number, minuteAngle: number): string {
  const normMin = ((minuteAngle % 360) + 360) % 360;
  const minutes = Math.round(normMin / 6) % 60;
  const normHour = ((hourAngle % 360) + 360) % 360;
  let hours = Math.floor((normHour + 0.5) / 30) % 12;
  if (hours === 0) hours = 12;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}
