import * as THREE from 'three';

const MAX_STEP = 1 / 120;
const MAX_FRAME = .25;
const LIMITS = {canopy: .35, flower: .45, shrub: .25, cloud: 4};
const bounded = (value, fallback, min, max) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;

/** Transient motion only; amplitude is radians for plants and world units for clouds. */
export class WindMotion {
  constructor(scene, settings = {}) {
    this.settings = settings;
    this.time = 0;
    this.nodes = [];
    this.directionX = 1;
    this.directionZ = 0;
    this.axis = new THREE.Vector3();
    this.rotation = new THREE.Quaternion();
    scene.updateMatrixWorld(true);
    scene.traverse(object => {
      const wind = object.userData.wind;
      if (!wind || !Object.hasOwn(LIMITS, wind.kind)) return;
      const world = object.getWorldPosition(new THREE.Vector3());
      const inverseParent = new THREE.Matrix4();
      const parentRotation = new THREE.Quaternion();
      if (object.parent) {
        inverseParent.copy(object.parent.matrixWorld).invert();
        object.parent.getWorldQuaternion(parentRotation).invert();
      }
      this.nodes.push({
        object,
        cloud: wind.kind === 'cloud',
        // Clouds proper (not other drifting motes) also circle the island's vertical axis.
        orbit: wind.kind === 'cloud' && object.name === 'cloud',
        amplitude: bounded(wind.amplitude, wind.kind === 'cloud' ? 1 : .08, 0, LIMITS[wind.kind]),
        phase: Number.isFinite(wind.phase) ? wind.phase % (Math.PI * 2) : 0,
        limit: LIMITS[wind.kind],
        position: object.position.clone(),
        quaternion: object.quaternion.clone(),
        scale: object.scale.clone(),
        worldX: world.x,
        worldZ: world.z,
        inverseParent,
        parentRotation,
        displacement: 0,
        velocity: 0,
      });
    });
  }

  step(dt) {
    const settings = this.settings;
    const rawX = settings.direction?.[0] ?? 1;
    const rawZ = settings.direction?.[1] ?? .28;
    // Scale before normalizing so even very large finite direction vectors stay usable.
    let dx = Number.isFinite(rawX) ? rawX : 0;
    let dz = Number.isFinite(rawZ) ? rawZ : 0;
    const directionScale = Math.max(Math.abs(dx), Math.abs(dz));
    if (directionScale > 0) {
      dx /= directionScale;
      dz /= directionScale;
      const length = Math.hypot(dx, dz);
      this.directionX = dx / length;
      this.directionZ = dz / length;
    }
    const strength = directionScale > 0 ? bounded(settings.strength, .8, 0, 4) : 0;
    const gust = bounded(settings.gust, .6, 0, 1);
    const frequency = bounded(settings.frequency, .45, 0, 8);
    const stiffness = bounded(settings.stiffness, 6, .1, 100);
    const damping = bounded(settings.damping, 4.5, 0, 50);
    const orbit = bounded(settings.cloudOrbit, .03, 0, .5);
    const elapsed = Number.isFinite(dt) ? Math.max(0, Math.min(MAX_FRAME, dt)) : 0;
    const steps = Math.ceil(elapsed / MAX_STEP);
    const h = steps > 0 ? elapsed / steps : 0;
    dx = this.directionX;
    dz = this.directionZ;

    // Semi-implicit spring integration, bounded to 30 small steps after a stalled frame.
    for (let step = 0; step < steps; step++) {
      this.time += h;
      const t = this.time * frequency;
      for (let i = 0; i < this.nodes.length; i++) {
        const node = this.nodes[i];
        const along = node.worldX * dx + node.worldZ * dz;
        const across = node.worldX * dz - node.worldZ * dx;
        // Large shared waves travel downwind. Only the tiny flutter uses per-node phase.
        const field = 1 + gust * (
          .35 * Math.sin(t - along * .35) +
          .2 * Math.sin(t * .61 - along * .17 + across * .11) +
          .05 * Math.sin(t * 2 - along * .5 + node.phase)
        );
        const target = Math.min(node.limit, node.amplitude * strength * field);
        const k = stiffness * (node.cloud ? .12 : 1);
        const drag = damping * (node.cloud ? .4 : 1);
        node.velocity += (k * (target - node.displacement) - drag * node.velocity) * h;
        node.displacement += node.velocity * h;
        if (node.displacement > node.limit) {
          node.displacement = node.limit;
          if (node.velocity > 0) node.velocity = 0;
        } else if (node.displacement < -node.limit) {
          node.displacement = -node.limit;
          if (node.velocity < 0) node.velocity = 0;
        }
        if (target === 0 && Math.abs(node.displacement) < 1e-9 && Math.abs(node.velocity) < 1e-9) {
          node.displacement = 0;
          node.velocity = 0;
        }
      }
    }

    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i];
      const object = node.object;
      object.position.copy(node.position);
      object.quaternion.copy(node.quaternion);
      object.scale.copy(node.scale);
      if (node.cloud) {
        // Inverse parent linear transform preserves a horizontal WORLD-space drift.
        // Gusts keep clouds near their circle; the orbit moves them continuously without wrapping or teleporting.
        let x = dx * node.displacement;
        let z = dz * node.displacement;
        if (node.orbit && orbit > 0) {
          const angle = this.time * orbit, c = Math.cos(angle), s = Math.sin(angle);
          x += node.worldX * c + node.worldZ * s - node.worldX;
          z += node.worldZ * c - node.worldX * s - node.worldZ;
        }
        const m = node.inverseParent.elements;
        object.position.x += m[0] * x + m[8] * z;
        object.position.y += m[1] * x + m[9] * z;
        object.position.z += m[2] * x + m[10] * z;
      } else if (node.displacement !== 0) {
        this.axis.set(dz, 0, -dx).applyQuaternion(node.parentRotation);
        this.rotation.setFromAxisAngle(this.axis, node.displacement);
        object.quaternion.premultiply(this.rotation);
      }
      object.updateMatrix();
    }
  }

  /** Restore snapshot geometry without changing the running clock or spring state. */
  restore() {
    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i];
      node.object.position.copy(node.position);
      node.object.quaternion.copy(node.quaternion);
      node.object.scale.copy(node.scale);
      node.object.updateMatrix();
    }
  }

  reset() {
    this.restore();
    this.time = 0;
    this.directionX = 1;
    this.directionZ = 0;
    for (let i = 0; i < this.nodes.length; i++) {
      this.nodes[i].displacement = 0;
      this.nodes[i].velocity = 0;
    }
  }
}
