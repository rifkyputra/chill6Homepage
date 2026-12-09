import {Color} from 'three';

// Distance is path length, drop is nonnegative head loss, speed is inlet speed.
// The mean of inlet/outlet speed avoids cancellation for nearly flat segments.
export function flowTravelTime(distance, drop, speed, gravity) {
  if(distance <= 0) return 0;
  const inlet = Math.max(0, speed);
  const outlet = Math.sqrt(inlet * inlet + 2 * Math.max(0, gravity) * Math.max(0, drop));
  return distance / (.5 * inlet + .5 * outlet);
}

const waterPars = /* glsl */`
  varying vec3 vLoungeFlow;
  uniform float loungeWaterTime;
  uniform float loungeWaterFrequency;
  uniform float loungeWaterRippleScale;
  uniform float loungeWaterContrast;
  uniform vec3 loungeWaterFoam;

  // x = surface height, y = foam/glint coverage. No imported shader code.
  vec2 loungeWaterSurface(vec3 coord) {
    float phase;
    float fine;
    float foam;
    if (coord.z < 0.5) {
      float radiusA = length(coord.xy - vec2(0.31, -0.27));
      float radiusB = length(coord.xy - vec2(-0.63, 0.48));
      phase = radiusA * loungeWaterRippleScale - loungeWaterTime * loungeWaterFrequency;
      float other = radiusB * loungeWaterRippleScale * 0.79 - loungeWaterTime * loungeWaterFrequency * 0.83;
      fine = (sin(phase) + 0.55 * sin(other)) / 1.55;
      foam = 0.35 * smoothstep(0.48, 0.95, fine);
    } else {
      // Every longitudinal term uses travelTime - clock: a crest moves toward
      // increasing travel time, with spatial speed determined by head loss.
      phase = (coord.x - loungeWaterTime) * loungeWaterFrequency * 6.28318530718;
      float lateral = coord.y * loungeWaterRippleScale;
      float lane = 0.5 + 0.5 * sin(lateral * 2.3 + 0.35 * sin(phase * 0.5));
      float crest = 0.5 + 0.5 * sin(phase + 0.8 * sin(lateral));
      float streak = smoothstep(0.55, 0.93, lane) * smoothstep(0.15, 0.85, crest);
      fine = sin(phase * 2.0 + lateral * 0.6) * 0.6 + sin(phase + lateral) * 0.4;
      float bank = smoothstep(0.62, 1.0, abs(coord.y));
      float fall = step(1.5, coord.z);
      foam = streak * (0.65 + fall * 0.25)
        + smoothstep(0.78, 0.99, crest) * (0.12 + bank * 0.22);
    }
    return vec2(fine * 0.012, clamp(foam, 0.0, 1.0));
  }
`;

const waterColor = /* glsl */`
  vec2 loungeSurface = loungeWaterSurface(vLoungeFlow);
  float loungeFoam = loungeSurface.y * loungeWaterContrast;
  diffuseColor.rgb = mix(diffuseColor.rgb, loungeWaterFoam, loungeFoam * 0.8);
`;

const waterNormal = /* glsl */`
  // Screen-space height derivatives perturb the existing view-space normal,
  // so flat pools, sloped streams and vertical falls retain their PBR lighting.
  vec3 loungeDx = dFdx(-vViewPosition);
  vec3 loungeDy = dFdy(-vViewPosition);
  vec3 loungeRx = cross(loungeDy, normal);
  vec3 loungeRy = cross(normal, loungeDx);
  float loungeDet = dot(loungeDx, loungeRx);
  float loungeHeight = loungeSurface.x * loungeWaterContrast;
  vec3 loungeGradient = dFdx(loungeHeight) * loungeRx + dFdy(loungeHeight) * loungeRy;
  if (abs(loungeDet) > 0.000000000001) {
    normal = normalize(abs(loungeDet) * normal - sign(loungeDet) * loungeGradient);
  }
`;

export class WaterMotion {
  constructor(scene, settings = {}) {
    // Speed/gravity are already encoded in serialized flowCoord.x by the
    // generator; multiplying the clock by speed would apply transport twice.
    this.uniforms = {
      loungeWaterTime: {value: 0},
      loungeWaterFrequency: {value: settings.frequency ?? 2.8},
      loungeWaterRippleScale: {value: settings.rippleScale ?? 7},
      loungeWaterContrast: {value: settings.contrast ?? .5},
      loungeWaterFoam: {value: new Color(settings.foam ?? '#f4fff6')},
    };
    this.entries = [];
    this.disposed = false;
    const materials = new Set();
    scene.traverse(object => {
      if(!object.isMesh || object.geometry?.getAttribute('flowCoord')?.itemSize !== 3) return;
      const candidates = Array.isArray(object.material) ? object.material : [object.material];
      for(const material of candidates) {
        if(material?.isMeshStandardMaterial && (material.name === 'water' || material.name === 'flow')) materials.add(material);
      }
    });
    for(const material of materials) {
      const originalCompile = material.onBeforeCompile;
      const originalCacheKey = material.customProgramCacheKey;
      const cacheKey = originalCacheKey.call(material);
      const uniforms = this.uniforms;
      const compile = function(shader, renderer) {
        originalCompile.call(this, shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec3 flowCoord;\nvarying vec3 vLoungeFlow;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoungeFlow = flowCoord;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\n' + waterPars)
          .replace('#include <color_fragment>', '#include <color_fragment>\n' + waterColor)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.38, loungeFoam * 0.6);')
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + waterNormal)
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += loungeWaterFoam * loungeFoam * 0.025;');
      };
      const programKey = () => cacheKey + '|chill6-water-v1';
      this.entries.push({material, originalCompile, originalCacheKey, compile, programKey});
      material.onBeforeCompile = compile;
      material.customProgramCacheKey = programKey;
      material.needsUpdate = true;
    }
  }

  step(dt) {
    if(!this.disposed && Number.isFinite(dt) && dt > 0) this.uniforms.loungeWaterTime.value += dt;
  }

  reset() {
    this.uniforms.loungeWaterTime.value = 0;
  }

  dispose() {
    for(const entry of this.entries) {
      const {material, originalCompile, originalCacheKey, compile, programKey} = entry;
      // Do not overwrite a later owner's hooks during scene teardown.
      if(material.onBeforeCompile === compile) material.onBeforeCompile = originalCompile;
      if(material.customProgramCacheKey === programKey) material.customProgramCacheKey = originalCacheKey;
      material.needsUpdate = true;
    }
    this.entries.length = 0;
    this.disposed = true;
  }
}
