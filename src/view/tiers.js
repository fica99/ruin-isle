// The largest picture of each tier, in pixels. Pace only changes the part drawn.
// What a place may ask of the two phone tiers: 120 draws and 450 000 triangles in view, 90 MB of targets, shadow maps and
// textures; of the top tier 250, 1 900 000 and 260 MB. A tier above the memory is never chosen; ?quality= may force one.
export const MEMORY = { phone: 90e6, other: 260e6 };
const tiers = [
  { grass: .34, most: 800000, samples: 0, glow: false, shadow: 1024, rain: .35 },
  { grass: .50, most: 1000000, samples: 4, glow: true, shadow: 1024, rain: .50 },
  { grass: .74, most: 2000000, samples: 4, glow: true, shadow: 2048, rain: .75 },
  { grass: 1, most: 3700000, samples: 4, glow: true, shadow: 2048, rain: 1 }
].map((row, index) => ({ ...row, index }));

export function pictureTiers(width, height, dpr, phone) {
  return tiers.map(row => {
    const ratio = Math.min(row.index === 3 ? Math.max(dpr, 1.25) : dpr, Math.sqrt(row.most / (width * height)));
    const w = Math.max(1, Math.floor(width * ratio)), h = Math.max(1, Math.floor(height * ratio));
    return { ...row, phone, w, h };
  });
}

/** The highest tier, from `from` down, whose memory fits; tier 0 when none does, as there is nothing lower. */
export function highest(tiers, fits, from = tiers.length - 1) {
  let i = from;
  while (i > 0 && !fits(tiers[i])) i--;
  return i;
}

/** Where the choice starts: a forced ?quality=, else phones 1 and others 2, under the memory cap. */
export const startTier = (tiers, fits, quality = null) => quality ?? Math.min(tiers[0].phone ? 1 : 2, highest(tiers, fits));

const rooms = { auto: [.70, .50], sharp: [.95, .70], smooth: [.45, .35] };

/** top: the highest tier the memory allows. */
export async function chooseTier(tiers, mode, slot, measure, top = 3) {
  const phone = tiers[0].phone, room = slot * rooms[mode][Number(phone)];
  top = Math.min(top, phone ? 1 : 3);
  let i = Math.min(phone ? 1 : 2, top), cost = await measure(tiers[i]);
  // A card that was asleep answers slowly at first: ask twice before giving up quality.
  if (cost > room) cost = Math.min(cost, await measure(tiers[i]));
  if (cost > room) {
    while (i > 0 && cost > room) cost = await measure(tiers[--i]);
  } else {
    while (i < top) {
      const from = tiers[i], next = tiers[i + 1];
      if (cost * next.w * next.h > room * from.w * from.h) break;
      cost = await measure(next);
      if (cost > room) break;
      i++;
    }
  }
  return tiers[i];
}

export async function batchCost(drawBatch) {
  const costs = [];
  // A batch measured while the page was hidden says nothing (Infinity): it is asked again.
  for (let tries = 0; costs.length < 5 && tries < 12; tries++) {
    const cost = await drawBatch();
    if (cost === Infinity) continue;
    const agrees = costs.some(ms => Math.max(cost, ms) <= 1.1 * Math.min(cost, ms));
    costs.push(cost);
    if (agrees) break;
  }
  return costs.length ? Math.min(...costs) : Infinity;
}
