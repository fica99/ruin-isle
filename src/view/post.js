// The last step: a soft glow round bright things, a gentle curve, a little warmth. One small chain of passes.
import * as THREE from 'three';

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const pass = (uniforms, fragmentShader) => new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false });

export function makePost(renderer) {
  const half = { type: THREE.HalfFloatType, depthBuffer: false };
  const scene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const steps = [0, 1, 2, 3, 4].map(() => new THREE.WebGLRenderTarget(4, 4, half));
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), camera = new THREE.Camera();
  quad.frustumCulled = false;
  const source = { value: null }, texel = { value: new THREE.Vector2() }, first = { value: 1 };
  const down = pass({ uFrom: source, uTexel: texel, uFirst: first }, /* glsl */`
varying vec2 vUv; uniform sampler2D uFrom; uniform vec2 uTexel; uniform float uFirst;
vec3 tap(vec2 o) { vec3 c = min(texture2D(uFrom, vUv + o * uTexel).rgb, vec3(6.)); float l = max(c.r, max(c.g, c.b)); return uFirst > .5 ? c * smoothstep(.95, 1.9, l) : c; }
void main() { gl_FragColor = vec4(tap(vec2(0.)) * .28 + (tap(vec2(1., 1.)) + tap(vec2(-1., 1.)) + tap(vec2(1., -1.)) + tap(vec2(-1., -1.))) * .18, 1.); }`);
  const up = pass({ uFrom: source, uTexel: texel }, /* glsl */`
varying vec2 vUv; uniform sampler2D uFrom; uniform vec2 uTexel;
void main() { vec3 c = vec3(0.); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture2D(uFrom, vUv + vec2(x, y) * uTexel).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); gl_FragColor = vec4(c / 16. * .86, 1.); }`);
  up.blending = THREE.AdditiveBlending;
  up.transparent = true;
  const grade = { uScene: { value: scene.texture }, uBloom: { value: steps[0].texture }, uGlow: { value: 1 }, uHurt: { value: 0 }, uFadeOut: { value: 0 }, uAspect: { value: 1 } };
  const last = pass(grade, /* glsl */`
varying vec2 vUv; uniform sampler2D uScene; uniform sampler2D uBloom; uniform float uGlow; uniform float uHurt; uniform float uFadeOut; uniform float uAspect;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = texture2D(uScene, vUv).rgb + texture2D(uBloom, vUv).rgb * .34 * uGlow;
  vec2 q = (vUv - .5) * vec2(mix(1., uAspect, .5), 1.);
  float edge = smoothstep(.35, 1.05, length(q) * 1.25);
  c *= 1. - edge * .34;
  c = mix(c, c * vec3(1.25, .55, .45), uHurt * (.25 + edge));
  // Straight up to the mid tones, a long soft shoulder above: colours stay as they were painted.
  c *= 1.06;
  vec3 over = max(c - .58, 0.); c = min(c, .58) + .42 * (1. - exp(-over / .50));
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = mix(vec3(l), c, 1.10);
  c = mix(c, c * vec3(.94, .97, 1.10), (1. - smoothstep(.0, .22, l)) * .7);
  c = max(c, 0.);
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
  c += (hash(gl_FragCoord.xy) - .5) / 255.;
  gl_FragColor = vec4(mix(c, vec3(.085, .075, .11), uFadeOut), 1.);
}`);
  const draw = (material, target) => { quad.material = material; renderer.setRenderTarget(target); renderer.render(quad, camera); };
  let glow = true;
  return {
    scene, grade,
    resize(w, h, samples) {
      if (scene.samples !== samples) { scene.dispose(); scene.samples = samples; }
      scene.setSize(w, h);
      steps.forEach((t, i) => t.setSize(Math.max(2, w >> i + 1), Math.max(2, h >> i + 1)));
      grade.uAspect.value = w / h;
    },
    setGlow(on) { glow = on; grade.uGlow.value = on ? 1 : 0; },
    render(world, eye) {
      renderer.setRenderTarget(scene);
      renderer.render(world, eye);
      renderer.autoClear = false;
      if (glow) {
        let from = scene;
        for (const [i, step] of steps.entries()) {
          source.value = from.texture;
          texel.value.set(1 / from.width, 1 / from.height);
          first.value = i ? 0 : 1;
          draw(down, step);
          from = step;
        }
        for (let i = steps.length - 1; i > 0; i--) {
          source.value = steps[i].texture;
          texel.value.set(1 / steps[i].width, 1 / steps[i].height);
          draw(up, steps[i - 1]);
        }
      }
      draw(last, null);
      renderer.autoClear = true;
    }
  };
}
