// Enamel set into a card's paper, under the lamp over the table: what of that light a shape keeps, and what it mirrors.
// Lengths are in units of a face's 64, and every number written here is linear light.

/** From above, and a little from the left. */
const LAMP = { x: 0.28, y: 0.96 };
const INLAY = {
  /** The wall the shape is set into: its shade under the rim nearest the lamp, and all round. */
  wall: { reach: 0.27, dark: 0.55 },
  rim: { reach: 0.42, dark: 0.26 },
  /** The lamp's wide soft reflection over a surface that swells a little, and the depth on the side away from it. */
  swell: { soft: 0.6, light: 0.075, deep: 0.18 },
  /** The lamp along the inside of that rim, and the thin lip of the far one. */
  crest: { at: 0.7, wide: 0.27, light: 0.075 },
  lip: { at: 0.26, wide: 0.17, light: 0.065 },
  /** What the shape's own edge leaves on the paper, on the side away from the lamp. */
  contact: { down: 0.6, soft: 0.5, dark: 0.45 },
};

const FAR = 1e12;
/** Squared distances to the nearest 0 of a line, in place. */
function nearest(line, n, at, from) {
  let k = 0;
  at[0] = 0;
  from[0] = -Infinity;
  from[1] = Infinity;
  const kept = line.slice(0, n);
  for (let q = 1; q < n; q++) {
    let s;
    do s = (kept[q] + q * q - kept[at[k]] - at[k] * at[k]) / (2 * (q - at[k]));
    while (s <= from[k] && --k >= 0);
    at[++k] = q;
    from[k] = s;
    from[k + 1] = Infinity;
  }
  for (let q = 0, i = 0; q < n; q++) {
    while (from[i + 1] < q) i++;
    line[q] = (q - at[i]) ** 2 + kept[at[i]];
  }
}

function lines(field, w, h, act) {
  const row = new Float64Array(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) row[x] = field[y * w + x];
    act(row, w);
    for (let x = 0; x < w; x++) field[y * w + x] = row[x];
  }
  const col = new Float64Array(h);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) col[y] = field[y * w + x];
    act(col, h);
    for (let y = 0; y < h; y++) field[y * w + x] = col[y];
  }
  return field;
}

/** How deep inside `mask` each of its pixels lies. */
function depth(mask, w, h) {
  const [at, from] = [new Int32Array(Math.max(w, h)), new Float64Array(Math.max(w, h) + 1)];
  return lines(Float64Array.from(mask, (v) => (v > 0.5 ? FAR : 0)), w, h, (line, n) => nearest(line, n, at, from)).map(Math.sqrt);
}

function soft(field, w, h, sigma) {
  const reach = Math.ceil(3 * sigma);
  const kernel = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-0.5 * ((i - reach) / sigma) ** 2));
  const sum = kernel.reduce((a, b) => a + b, 0);
  return lines(Float64Array.from(field), w, h, (line, n) => {
    const was = line.slice(0, n);
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (let j = -reach; j <= reach; j++) v += kernel[j + reach] * was[Math.min(n - 1, Math.max(0, i + j))];
      line[i] = v / sum;
    }
  });
}

const bell = (v, { at, wide }) => Math.exp(-(((v - at) / wide) ** 2));

/** `mask` is the shape, 0 to 1, with `px` pixels a unit. `keeps` multiplies what lies there, shape or paper; `mirrors` is added to it. A figure's picture has its own swell: `swells` off. */
export function inlaid(mask, w, h, px, swells = true) {
  const deep = depth(mask, w, h);
  const slope = soft(deep.map((d) => 1 - Math.exp(-d / px / 0.7)), w, h, 0.17 * px);
  const { wall, rim, swell, crest, lip, contact } = INLAY;
  const dome = swells && soft(deep.map((d) => Math.exp(-d / px / 1.6)), w, h, swell.soft * px);
  const under = soft(mask, w, h, contact.soft * px);
  const drop = Math.round(contact.down * px);
  const [keeps, mirrors] = [new Float64Array(w * h).fill(1), new Float64Array(w * h)];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (mask[i] <= 0.5) {
        const shade = y >= drop ? under[i - drop * w] : 0;
        if (shade > 0.002) keeps[i] = 1 - contact.dark * shade;
        continue;
      }
      const [gx, gy, d] = [slope[i + 1] - slope[i - 1], slope[i + w] - slope[i - w], deep[i] / px];
      const facing = (LAMP.x * gx + LAMP.y * gy) / (Math.hypot(gx, gy) + 1e-5);
      const [to, off] = [Math.max(0, facing), Math.max(0, -facing)];
      keeps[i] = 1 - wall.dark * to * Math.exp(-((d / wall.reach) ** 2)) - rim.dark * Math.exp(-d / rim.reach);
      if (dome) {
        // In units of the slope just inside a wide mark's rim.
        const lean = (3.2 * px * (LAMP.x * (dome[i + 1] - dome[i - 1]) + LAMP.y * (dome[i + w] - dome[i - w]))) / 2;
        keeps[i] *= 1 - swell.deep * Math.min(1, Math.max(0, -lean));
        mirrors[i] = swell.light * Math.min(1, Math.max(0, lean)) ** 2.4 * (1 - Math.exp(-((d / 0.9) ** 2)));
      }
      mirrors[i] += crest.light * to ** 1.6 * bell(d, crest) + lip.light * off ** 1.3 * bell(d, lip);
    }
  return { keeps, mirrors };
}

/** The paper's own light at a point of the card, in shares of it: `falls` off down the card and off its long edges, and the lamp's soft `sheen` near its top. */
export function lampAt(u, v) {
  const across = Math.abs(2 * u - 1);
  return { falls: 1 - 0.05 * across ** 2.6, sheen: Math.exp(-(((v - 0.17 - 0.05 * across ** 2) / 0.21) ** 2)) * (1 - 0.5 * across ** 2) };
}

/** What the board's cut edge does to the light on it, by how far `inside` the card's outline a point lies and how much that side turns `away` from the lamp. */
export function cutEdge(inside, away) {
  const line = Math.min(1, Math.max(0, 1.25 - inside / 0.23));
  const turn = Math.max(0, 1 - inside / 1.04) ** 2;
  const off = Math.max(0, away);
  return { keeps: 1 - 0.05 * turn * off - 0.16 * line * off, mirrors: 0.06 * line * Math.max(0, -away) };
}
