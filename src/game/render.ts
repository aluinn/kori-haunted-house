// Puts the picture on screen, with antialiasing and glow chosen by the graphics level.
// The scene is always drawn with the same colours; anything extra is worked on afterwards,
// so no level can come out brighter in the dark than another.
import * as THREE from 'three';
import type { Graphics } from '../graphics';

const VERTEX = 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

function pass(fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false });
}

export function createPipeline(renderer: THREE.WebGLRenderer) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const stage = new THREE.Scene().add(quad);
  const size = new THREE.Vector2();
  let frame: THREE.WebGLRenderTarget | null = null; // the drawn scene
  let blur: THREE.WebGLRenderTarget[] = []; // two quarter-size pictures for the glow

  const bright = pass(
    `uniform sampler2D map; varying vec2 v;
     void main() { vec3 c = texture2D(map, v).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(0.72, 1.0, l), 1.0); }`,
    { map: { value: null } },
  );
  const spread = pass(
    `uniform sampler2D map; uniform vec2 step; varying vec2 v;
     void main() {
       vec3 c = texture2D(map, v).rgb * 0.227;
       c += (texture2D(map, v + step * 1.385).rgb + texture2D(map, v - step * 1.385).rgb) * 0.316;
       c += (texture2D(map, v + step * 3.231).rgb + texture2D(map, v - step * 3.231).rgb) * 0.070;
       gl_FragColor = vec4(c, 1.0);
     }`,
    { map: { value: null }, step: { value: new THREE.Vector2() } },
  );
  // The last step: copy to the screen, smoothing edges (FXAA) and adding the glow if asked.
  const finish = pass(
    `uniform sampler2D map; uniform sampler2D halo; uniform vec2 texel; uniform float fxaa; uniform float glow; varying vec2 v;
     float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
     void main() {
       vec3 c = texture2D(map, v).rgb;
       if (fxaa > 0.5) {
         float nw = luma(texture2D(map, v + texel * vec2(-1.0, -1.0)).rgb), ne = luma(texture2D(map, v + texel * vec2(1.0, -1.0)).rgb);
         float sw = luma(texture2D(map, v + texel * vec2(-1.0, 1.0)).rgb), se = luma(texture2D(map, v + texel * vec2(1.0, 1.0)).rgb);
         float m = luma(c);
         float low = min(m, min(min(nw, ne), min(sw, se))), high = max(m, max(max(nw, ne), max(sw, se)));
         vec2 dir = vec2((sw + se) - (nw + ne), (nw + sw) - (ne + se));
         dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + max((nw + ne + sw + se) * 0.03125, 0.0078125)), -8.0, 8.0) * texel;
         vec3 a = 0.5 * (texture2D(map, v + dir * -0.1667).rgb + texture2D(map, v + dir * 0.1667).rgb);
         vec3 b = a * 0.5 + 0.25 * (texture2D(map, v + dir * -0.5).rgb + texture2D(map, v + dir * 0.5).rgb);
         c = (luma(b) < low || luma(b) > high) ? a : b;
       }
       if (glow > 0.0) c += texture2D(halo, v).rgb * glow;
       gl_FragColor = vec4(c, 1.0);
     }`,
    { map: { value: null }, halo: { value: null }, texel: { value: new THREE.Vector2() }, fxaa: { value: 0 }, glow: { value: 0 } },
  );

  function draw(material: THREE.ShaderMaterial, into: THREE.WebGLRenderTarget | null) {
    quad.material = material;
    renderer.setRenderTarget(into);
    renderer.render(stage, camera);
  }

  /** The scene's own picture, coloured exactly as it would be straight to the screen. */
  function sceneTarget(width: number, height: number, samples: number) {
    if (frame && frame.width === width && frame.height === height && frame.samples === samples) return frame;
    frame?.dispose();
    frame = new THREE.WebGLRenderTarget(width, height, { samples });
    // Three.js only writes screen colours into a target marked this way (as it does for headsets).
    (frame as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    frame.texture.colorSpace = THREE.SRGBColorSpace;
    frame.texture.internalFormat = 'RGBA8';
    for (const target of blur) target.dispose();
    const quarter = () => new THREE.WebGLRenderTarget(Math.max(1, width >> 2), Math.max(1, height >> 2), { depthBuffer: false });
    blur = [quarter(), quarter()];
    return frame;
  }

  return {
    render(scene: THREE.Scene, eye: THREE.Camera, g: Graphics): void {
      if (!g.samples && !g.fxaa && !g.glow) {
        renderer.setRenderTarget(null);
        renderer.render(scene, eye);
        return;
      }
      renderer.getDrawingBufferSize(size);
      const target = sceneTarget(size.x, size.y, g.samples);
      renderer.setRenderTarget(target);
      renderer.render(scene, eye);
      if (g.glow) {
        const [a, b] = blur;
        bright.uniforms.map.value = target.texture;
        draw(bright, a);
        for (const reach of [1, 2]) {
          spread.uniforms.map.value = a.texture;
          spread.uniforms.step.value.set(reach / a.width, 0);
          draw(spread, b);
          spread.uniforms.map.value = b.texture;
          spread.uniforms.step.value.set(0, reach / a.height);
          draw(spread, a);
        }
      }
      finish.uniforms.map.value = target.texture;
      finish.uniforms.halo.value = blur[0].texture;
      finish.uniforms.texel.value.set(1 / size.x, 1 / size.y);
      finish.uniforms.fxaa.value = g.fxaa ? 1 : 0;
      finish.uniforms.glow.value = g.glow;
      draw(finish, null);
    },
  };
}
