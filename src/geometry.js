// Shapes, noise and collision on a plane: nothing here knows a place.
// Plane x/z, y up, 1 unit is about 1 m.

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
export const circle = (x, z, cx, cz, r) => Math.hypot(x - cx, z - cz) - r;
export const box = (x, z, x0, x1, z0, z1) => {
  const dx = Math.max(x0 - x, x - x1), dz = Math.max(z0 - z, z - z1);
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0);
};

function hash(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) | 0;
  n = Math.imul(n ^ n >>> 13, 1274126177);
  return ((n ^ n >>> 16) >>> 0) / 4294967296;
}
export function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return mix(mix(hash(ix, iz), hash(ix + 1, iz), u), mix(hash(ix, iz + 1), hash(ix + 1, iz + 1), u), v);
}
export const fbm = (x, z) => noise(x, z) * .55 + noise(x * 2.1 + 7, z * 2.1 - 3) * .29 + noise(x * 4.3 - 11, z * 4.3 + 5) * .16;

/** Nothing moves farther than this between two looks at the walls. */
export const STRIDE = .12;

const solid = (c, gates) => !c.gate || !gates || gates[c.gate] !== 'open';

/** Collision for one place. `walk` is below zero where you may stand, `colliders` are the solid things on it. */
export function makeGround({ walk, colliders }) {
  /** Pushes a disc out of everything solid and back onto the land. Changes and returns `p`; `p.hit` says if it touched. */
  function settle(p, radius, gates, extra) {
    p.hit = false;
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (const list of extra ? [colliders, extra] : [colliders]) for (const c of list) {
        if (!solid(c, gates)) continue;
        if (c.box) {
          const dx = p.x - c.x, dz = p.z - c.z;
          const qx = clamp(dx, -c.hx, c.hx), qz = clamp(dz, -c.hz, c.hz);
          let nx = dx - qx, nz = dz - qz, gap = Math.hypot(nx, nz);
          if (gap >= radius) continue;
          if (gap > 1e-9) {
            p.x = c.x + qx + nx / gap * radius;
            p.z = c.z + qz + nz / gap * radius;
          } else if (c.hx - Math.abs(dx) < c.hz - Math.abs(dz)) p.x = c.x + (dx < 0 ? -1 : 1) * (c.hx + radius);
          else p.z = c.z + (dz < 0 ? -1 : 1) * (c.hz + radius);
        } else {
          const dx = p.x - c.x, dz = p.z - c.z, gap = Math.hypot(dx, dz), need = c.r + radius;
          if (gap >= need) continue;
          p.x = c.x + (gap > 1e-9 ? dx / gap : 1) * need;
          p.z = c.z + (gap > 1e-9 ? dz / gap : 0) * need;
        }
        p.hit = moved = true;
      }
      const d = walk(p.x, p.z) + radius;
      if (d > 1e-6) {
        const e = .01;
        const gx = walk(p.x + e, p.z) - walk(p.x - e, p.z), gz = walk(p.x, p.z + e) - walk(p.x, p.z - e);
        const g = Math.hypot(gx, gz) || 1;
        p.x -= gx / g * d;
        p.z -= gz / g * d;
        p.hit = moved = true;
      }
      if (!moved) break;
    }
    return p;
  }

  /** Moves a disc by (dx, dz) in small steps, sliding along what it meets. */
  function slide(p, dx, dz, radius, gates, extra) {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / STRIDE));
    let hit = false;
    for (let i = 0; i < steps; i++) {
      p.x += dx / steps;
      p.z += dz / steps;
      settle(p, radius, gates, extra);
      hit ||= p.hit;
    }
    p.hit = hit;
    return p;
  }

  /** Distance along a ray to the first solid thing, up to `far`. `skip` names colliders to ignore. */
  function raycast(x, z, dx, dz, far, gates, skip = []) {
    let best = far;
    for (const c of colliders) {
      if (!solid(c, gates) || skip.includes(c.name)) continue;
      if (c.box) {
        let t0 = -Infinity, t1 = Infinity;
        for (const [o, d, h] of [[x - c.x, dx, c.hx], [z - c.z, dz, c.hz]]) {
          if (Math.abs(d) < 1e-9) { if (Math.abs(o) > h) t0 = Infinity; continue; }
          const a = (-h - o) / d, b = (h - o) / d;
          t0 = Math.max(t0, Math.min(a, b));
          t1 = Math.min(t1, Math.max(a, b));
        }
        if (t0 <= t1 && t1 > 0) best = Math.min(best, Math.max(0, t0));
      } else {
        const ox = x - c.x, oz = z - c.z, b = ox * dx + oz * dz, q = ox * ox + oz * oz - c.r * c.r, disc = b * b - q;
        if (disc < 0) continue;
        const t = -b - Math.sqrt(disc);
        if (t > 0) best = Math.min(best, t);
        else if (q < 0) best = 0;
      }
    }
    return best;
  }

  return { settle, slide, raycast };
}
