const clamp = (value, min, max) => Math.min(max,Math.max(min,value));
export const clampZoom = value => clamp(value,.7,2);

// One gesture lasts until every pointer is released. Changing finger count rebases
// the camera, but never turns a pinch (or a cancelled touch) back into a walking tap.
export class CameraGesture {
  pointers = new Map();
  moved = false;
  changed = false;

  reset() {
    this.pointers.clear();
    this.moved = this.changed = false;
  }
  rebase(camera) {
    const iterator = this.pointers.values(), first = iterator.next().value, second = iterator.next().value;
    this.x = first.x; this.y = first.y;
    this.distance = second ? Math.hypot(second.x-first.x,second.y-first.y) : 0;
    this.azimuth = camera.azimuth; this.elevation = camera.elevation; this.zoom = camera.zoom;
  }
  start(event,camera) {
    if(!this.pointers.size) {this.moved = this.changed = false;this.threshold = event.pointerType === 'touch' ? 10 : 6;}
    this.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    if(this.pointers.size > 1) this.moved = true;
    this.rebase(camera);
  }
  move(event,camera,enabled=true) {
    const point = this.pointers.get(event.pointerId);
    if(!point) return false;
    point.x = event.clientX; point.y = event.clientY;
    if(this.pointers.size > 1) {
      if(!enabled) return false;
      if(this.distance < 1) {this.rebase(camera);return false;}
      const iterator = this.pointers.values(), first = iterator.next().value, second = iterator.next().value;
      const zoom = clampZoom(this.zoom*Math.hypot(second.x-first.x,second.y-first.y)/this.distance);
      if(zoom === camera.zoom) return false;
      camera.zoom = zoom;
    } else {
      const dx = point.x-this.x, dy = point.y-this.y;
      if(Math.hypot(dx,dy) > this.threshold) this.moved = true;
      if(!this.moved || !enabled) return false;
      const azimuth = this.azimuth-dx*.006, elevation = clamp(this.elevation+dy*.003,.28,.95);
      if(azimuth === camera.azimuth && elevation === camera.elevation) return false;
      camera.azimuth = azimuth; camera.elevation = elevation;
    }
    this.changed = true;
    return true;
  }
  end(id,camera,cancelled=false) {
    if(!this.pointers.delete(id)) return null;
    if(cancelled) this.moved = true;
    if(this.pointers.size) {this.moved = true;this.rebase(camera);return null;}
    const result = this.changed ? 'change' : this.moved ? null : 'tap';
    this.reset();
    return result;
  }
}
