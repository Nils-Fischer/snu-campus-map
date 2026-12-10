export interface Env {
  DB: D1Database;
  /** Basemap tiles live under tiles/. */
  TILES: R2Bucket;
  /** Google AI Studio key for the menu translations. */
  GEMINI_API_KEY?: string;
}
