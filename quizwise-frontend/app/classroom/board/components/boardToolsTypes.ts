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
  | "timeline";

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
 * yapışkan not ve boşluk doldurma maske katmanı render edilir.
 */
export interface PageLayerState {
  stickyNotes: StickyNoteItem[];
  clozeMasks: ClozeMaskItem[];
}

export type PageStateMap = Record<number, PageLayerState>;

export const EMPTY_PAGE_LAYER_STATE: PageLayerState = {
  stickyNotes: [],
  clozeMasks: [],
};

export const DEFAULT_SPOTLIGHT_STATE: SpotlightState = {
  active: false,
  x: 0.25,
  y: 0.25,
  w: 0.5,
  h: 0.35,
};

export function createEmptyPageLayer(): PageLayerState {
  return {
    stickyNotes: [],
    clozeMasks: [],
  };
}

export function getPageLayer(map: PageStateMap, pageNum: number): PageLayerState {
  return map[pageNum] || EMPTY_PAGE_LAYER_STATE;
}
