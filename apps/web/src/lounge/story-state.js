const HOUR = 3600000;
export const STORY_LIMIT = 6;
export const storyDay = time => new Date(time + 7 * HOUR).toISOString().slice(0, 10);
export const nextStoryDay = time => Date.parse(`${storyDay(time)}T00:00:00+07:00`) + 24 * HOUR;
export const storyCount = (items, time) => items.filter(item => item.expiresAt > time && storyDay(item.createdAt) === storyDay(time)).length;
export function storyTimeLeft(expiresAt, time) {
  const minutes = Math.max(0, Math.ceil((expiresAt - time) / 60000));
  return minutes > 60 ? `${Math.ceil(minutes / 60)} jam` : `${minutes} menit`;
}
export function storyAge(createdAt, time) {
  const minutes = Math.max(0, Math.floor((time - createdAt) / 60000));
  return minutes < 1 ? 'Baru saja' : minutes < 60 ? `${minutes} menit lalu` : `${Math.floor(minutes / 60)} jam lalu`;
}

// Independent from the DOM/clock: hidden pages, explicit pause, and pointer holds
// never consume playback time. Reconciliation keeps identity through deletion/expiry.
export class StoryPlayer {
  items = [];
  id = null;
  elapsed = 0;
  paused = false;
  held = false;
  constructor(duration = 8000) {this.duration = duration;}
  get index() {return this.items.findIndex(item => item.id === this.id);}
  get current() {return this.items[this.index] ?? null;}
  get progress() {return Math.min(1, this.elapsed / this.duration);}
  open(items, id = items[0]?.id) {this.items = items; this.id = id ?? null; this.elapsed = 0; this.paused = false; this.held = false;}
  sync(items) {
    const index = this.index;
    this.items = items;
    if(this.id && !items.some(item => item.id === this.id)) {
      this.id = items[Math.min(Math.max(0, index), items.length - 1)]?.id ?? null;
      this.elapsed = 0;
    }
  }
  close() {this.id = null; this.elapsed = 0; this.held = false;}
  move(direction) {
    const index = this.index + direction;
    this.id = this.items[Math.max(0, index)]?.id ?? null;
    this.elapsed = 0; this.held = false;
  }
  tick(delta, visible = true) {
    if(!this.current || this.paused || this.held || !visible) return false;
    this.elapsed += Math.max(0, delta);
    if(this.elapsed < this.duration) return false;
    this.move(1); return true;
  }
}
