/* The signed-in user's own photos of places. The browser shrinks each photo to WebP
   (JPEG where the browser cannot write WebP) before it uploads it to the Worker. */

export type Photo = { id: string; place: string; w: number; h: number; at: string };

const MAX_SIDE = 1600;

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, type, quality);
  });

/** Scale the image down to MAX_SIDE on its long side and encode it. */
async function shrink(file: File) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D is not available.");
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  let blob = await toBlob(canvas, "image/webp", 0.82);
  if (blob?.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", 0.85);
  if (!blob) throw new Error("The browser could not encode the photo");
  return { blob, width, height };
}

export const photoUrl = (photo: Photo) => `/api/photos/${encodeURIComponent(photo.id)}`;

export class PhotoStore {
  private byPlace = new Map<string, Photo[]>();
  private listeners = new Set<(place: string | null) => void>();
  /** Uploads in progress, per place. */
  readonly uploading = new Map<string, number>();
  /** The last upload or delete error, per place. */
  /** The last failure per place: how many uploads failed, or a failed delete. */
  readonly errors = new Map<string, { kind: "upload"; count: number } | { kind: "delete" }>();

  onChange(fn: (place: string | null) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(place: string | null) {
    for (const listener of this.listeners) listener(place);
  }

  forPlace(place: string): readonly Photo[] {
    return this.byPlace.get(place) ?? [];
  }

  async load() {
    const response = await fetch("/api/photos", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { photos } = (await response.json()) as { photos: Photo[] };
    this.byPlace.clear();
    for (const photo of photos) this.push(photo);
    this.emit(null);
  }

  private push(photo: Photo) {
    const list = this.byPlace.get(photo.place) ?? [];
    list.push(photo);
    this.byPlace.set(photo.place, list);
  }

  private count(place: string, delta: number) {
    const next = (this.uploading.get(place) ?? 0) + delta;
    if (next > 0) this.uploading.set(place, next);
    else this.uploading.delete(place);
  }

  /** Upload the files one at a time, in order. */
  async add(place: string, files: readonly File[]) {
    this.errors.delete(place);
    this.count(place, files.length);
    this.emit(place);
    let failed = 0;
    for (const file of files) {
      try {
        const { blob, width, height } = await shrink(file);
        const query = new URLSearchParams({ place, w: String(width), h: String(height) });
        const response = await fetch(`/api/photos?${query}`, {
          method: "POST",
          headers: { "content-type": blob.type },
          body: blob,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        this.push(((await response.json()) as { photo: Photo }).photo);
      } catch {
        failed++;
      }
      this.count(place, -1);
      this.emit(place);
    }
    if (failed) {
      this.errors.set(place, { kind: "upload", count: failed });
      this.emit(place);
    }
  }

  async remove(photo: Photo) {
    this.errors.delete(photo.place);
    const response = await fetch(photoUrl(photo), { method: "DELETE" }).catch(() => null);
    if (!response?.ok && response?.status !== 404) {
      this.errors.set(photo.place, { kind: "delete" });
      this.emit(photo.place);
      return;
    }
    const list = this.forPlace(photo.place).filter((p) => p.id !== photo.id);
    if (list.length) this.byPlace.set(photo.place, list);
    else this.byPlace.delete(photo.place);
    this.emit(photo.place);
  }
}
