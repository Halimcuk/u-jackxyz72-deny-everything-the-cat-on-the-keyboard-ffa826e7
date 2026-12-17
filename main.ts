// Deny Everything: The Cat on the Keyboard
// One picture, one joke: an orange cat sits squarely on the keyboard,
// caught in the act. Its paw is still planted on a glowing key and
// the monitor behind it glows with the gibberish it just typed, yet
// the face denies everything: huge round eyes, raised brows, a small
// "o" mouth and the other paw held up in protest. Close-up framing so
// face, paw, keyboard and screen all read at thumbnail size.
// Rasterizer is standard library only: shapes are signed-distance
// fills on an RGB buffer and the PNG is written by hand with
// node:zlib deflate plus a CRC table. No external dependencies, no
// network, deterministic bytes every run.
import { deflateSync } from "node:zlib";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = 1024;
const H = 1024;
const px = new Uint8Array(W * H * 3);

type RGB = [number, number, number];

function blend(x: number, y: number, c: RGB, a: number): void {
  if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
  const i = (y * W + x) * 3;
  const t = a > 1 ? 1 : a;
  px[i] = px[i] + (c[0] - px[i]) * t;
  px[i + 1] = px[i + 1] + (c[1] - px[i + 1]) * t;
  px[i + 2] = px[i + 2] + (c[2] - px[i + 2]) * t;
}

// Coverage from a signed distance: 1 well inside, 0 well outside,
// smooth across roughly one pixel of edge.
function cover(d: number): number {
  const a = 0.5 - d;
  return a < 0 ? 0 : a > 1 ? 1 : a;
}

function fillBox(
  x0: number, y0: number, x1: number, y1: number,
  fn: (x: number, y: number) => [RGB, number] | null,
): void {
  const xa = Math.max(0, Math.floor(x0));
  const xb = Math.min(W - 1, Math.ceil(x1));
  const ya = Math.max(0, Math.floor(y0));
  const yb = Math.min(H - 1, Math.ceil(y1));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const hit = fn(x + 0.5, y + 0.5);
      if (hit) blend(x, y, hit[0], hit[1]);
    }
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
  fillBox(cx - rx - 2, cy - ry - 2, cx + rx + 2, cy + ry + 2, (x, y) => {
    const dx = (x - cx) / rx;
    const dy = (y - cy) / ry;
    const d = (Math.sqrt(dx * dx + dy * dy) - 1) * Math.min(rx, ry);
    return [c, cover(d)];
  });
}

function ring(cx: number, cy: number, rx: number, ry: number, w: number, c: RGB): void {
  fillBox(cx - rx - w, cy - ry - w, cx + rx + w, cy + ry + w, (x, y) => {
    const dx = (x - cx) / rx;
    const dy = (y - cy) / ry;
    const d = Math.abs(Math.sqrt(dx * dx + dy * dy) - 1) * Math.min(rx, ry) - w / 2;
    return [c, cover(d)];
  });
}

function capsule(
  x0: number, y0: number, x1: number, y1: number, r: number, c: RGB,
): void {
  const vx = x1 - x0;
  const vy = y1 - y0;
  const len2 = vx * vx + vy * vy;
  fillBox(
    Math.min(x0, x1) - r - 2, Math.min(y0, y1) - r - 2,
    Math.max(x0, x1) + r + 2, Math.max(y0, y1) + r + 2,
    (x, y) => {
      let t = len2 === 0 ? 0 : ((x - x0) * vx + (y - y0) * vy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = x - (x0 + vx * t);
      const dy = y - (y0 + vy * t);
      return [c, cover(Math.sqrt(dx * dx + dy * dy) - r)];
    },
  );
}

function polygon(points: [number, number][], c: RGB): void {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  fillBox(Math.min(...xs) - 1, Math.min(...ys) - 1,
    Math.max(...xs) + 1, Math.max(...ys) + 1, (x, y) => {
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i];
        const [xj, yj] = points[j];
        if ((yi > y) !== (yj > y) &&
            x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
          inside = !inside;
        }
      }
      return inside ? [c, 1] : null;
    });
}

function roundRect(
  x0: number, y0: number, x1: number, y1: number, r: number, c: RGB,
): void {
  fillBox(x0 - 2, y0 - 2, x1 + 2, y1 + 2, (x, y) => {
    const qx = Math.max(x0 + r - x, x - (x1 - r), 0);
    const qy = Math.max(y0 + r - y, y - (y1 - r), 0);
    const outside = Math.sqrt(qx * qx + qy * qy);
    const inside = Math.min(
      Math.max(x0 - x, x - x1, y0 - y, y - y1), 0);
    return [c, cover(outside + inside - r)];
  });
}

// Tiny 5x7 pixel font, only the keys a cat can mash.
const FONT: Record<string, string[]> = {
  a: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  s: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  d: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  f: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  g: [".####", "#....", "#....", "#.###", "#...#", "#...#", ".###."],
  h: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  j: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  k: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  l: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  w: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  e: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  r: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  t: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  u: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  i: [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  o: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  p: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  x: ["#...#", ".#.#.", "..#..", "..#..", "..#..", ".#.#.", "#...#"],
  c: [".####", "#....", "#....", "#....", "#....", "#....", ".####"],
  v: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  b: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  n: ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
  m: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  ";": ["..##.", "..##.", ".....", "..##.", "..##.", "..#..", ".#..."],
  ",": [".....", ".....", ".....", ".....", ".##..", ".##..", ".#..."],
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
};

function gibberish(text: string, x: number, y: number, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of text) {
    const glyph = FONT[ch];
    if (glyph) {
      for (let r = 0; r < 7; r++) {
        for (let col = 0; col < 5; col++) {
          if (glyph[r][col] === "#") {
            fillBox(cx + col * scale, y + r * scale,
              cx + (col + 1) * scale - 1, y + (r + 1) * scale - 1,
              () => [c, 1]);
          }
        }
      }
    }
    cx += 6 * scale;
  }
}

const NAVY: RGB = [16, 22, 44];
const TEAL: RGB = [24, 190, 175];
const ORANGE: RGB = [240, 140, 40];
const ORANGE_DARK: RGB = [196, 96, 22];
const CREAM: RGB = [255, 238, 210];
const PINK: RGB = [245, 130, 150];
const INK: RGB = [30, 24, 28];

function draw(): void {
  // Room: deep navy, lighter toward the monitor glow.
  fillBox(0, 0, W - 1, H - 1, (x, y) => {
    const glow = Math.max(0, 1 - Math.hypot(x - 790, y - 250) / 780);
    const base: RGB = [
      NAVY[0] + 26 * glow,
      NAVY[1] + 52 * glow,
      NAVY[2] + 58 * glow - 18 * (y / H),
    ];
    return [base, 1];
  });

  // Monitor behind the cat's right shoulder, screen glowing with the
  // gibberish it just typed.
  roundRect(548, 58, 986, 486, 26, [22, 26, 38]);
  roundRect(572, 82, 962, 438, 14, [10, 58, 62]);
  fillBox(572, 82, 962, 438, (x, y) => {
    const t = (y - 82) / 356;
    return [[10 + 8 * t, 58 + 34 * (1 - t), 62 + 30 * (1 - t)], 0.55];
  });
  const glowText: RGB = [150, 255, 220];
  gibberish("asdfghjkl;", 648, 116, 4, glowText);
  gibberish("qwertyuiop", 648, 176, 4, glowText);
  gibberish("zxcvbnm,,,", 648, 236, 4, glowText);
  gibberish("asdf asdf", 648, 296, 4, glowText);
  gibberish("hjkl;;;;", 648, 356, 4, glowText);
  roundRect(806, 356, 838, 392, 3, [220, 255, 240]); // cursor block
  polygon([[730, 486], [806, 486], [830, 548], [706, 548]], [22, 26, 38]);

  // Keyboard across the bottom, seen from slightly above.
  polygon([[16, 1024], [120, 648], [904, 648], [1012, 1024]], [38, 42, 60]);
  polygon([[34, 1010], [134, 664], [890, 664], [994, 1010]], [52, 58, 80]);
  // Key grid in perspective: rows widen as they come toward us.
  for (let row = 0; row < 5; row++) {
    const t0 = row / 5;
    const t1 = (row + 1) / 5;
    const yTop = 680 + 300 * t0 * t0 + 16 * t0;
    const yBot = 680 + 300 * t1 * t1 + 16 * t1;
    const xL0 = 150 - 104 * t0;
    const xR0 = 876 + 104 * t0;
    const xL1 = 150 - 104 * t1;
    const xR1 = 876 + 104 * t1;
    for (let col = 0; col < 12; col++) {
      const u0 = col / 12;
      const u1 = (col + 1) / 12;
      const gap = 5;
      const key: [number, number][] = [
        [xL0 + (xR0 - xL0) * u0 + gap, yTop + 4],
        [xL0 + (xR0 - xL0) * u1 - gap, yTop + 4],
        [xL1 + (xR1 - xL1) * u1 - gap, yBot - 4],
        [xL1 + (xR1 - xL1) * u0 + gap, yBot - 4],
      ];
      const shade = 96 + row * 10 + ((col * 7 + row * 3) % 3) * 8;
      polygon(key, [shade, shade + 8, shade + 30]);
    }
  }
  // The one key still being pressed glows yellow under the paw.
  ellipse(792, 908, 142, 62, [255, 196, 40]);
  ellipse(792, 908, 110, 46, [255, 224, 110]);

  // Tail curling out on the right, striped.
  capsule(620, 940, 860, 968, 34, ORANGE);
  capsule(860, 968, 946, 922, 30, ORANGE);
  capsule(806, 952, 812, 984, 32, ORANGE_DARK);

  // Body sitting squarely on the keys.
  ellipse(420, 776, 262, 248, ORANGE);
  ellipse(420, 838, 162, 166, CREAM);

  // Left paw held up in protest: "not me."
  capsule(238, 742, 128, 548, 58, ORANGE);
  ellipse(118, 512, 66, 76, ORANGE);
  ellipse(118, 528, 44, 52, CREAM);
  capsule(92, 478, 92, 512, 7, ORANGE_DARK);
  capsule(122, 470, 122, 506, 7, ORANGE_DARK);
  capsule(150, 480, 148, 512, 7, ORANGE_DARK);

  // Ears, one tipped sideways like it heard its name.
  polygon([[238, 300], [206, 96], [392, 196]], ORANGE);
  polygon([[262, 268], [244, 150], [350, 206]], PINK);
  polygon([[618, 300], [700, 116], [478, 192]], ORANGE);
  polygon([[592, 266], [646, 160], [512, 204]], PINK);

  // Head: the whole denial lives here.
  ellipse(428, 438, 252, 238, ORANGE);
  // Forehead stripes.
  capsule(428, 214, 428, 286, 13, ORANGE_DARK);
  capsule(356, 226, 366, 292, 12, ORANGE_DARK);
  capsule(500, 226, 490, 292, 12, ORANGE_DARK);
  capsule(288, 262, 312, 318, 11, ORANGE_DARK);
  capsule(568, 262, 544, 318, 11, ORANGE_DARK);
  // Cheek stripes.
  capsule(196, 470, 262, 486, 10, ORANGE_DARK);
  capsule(660, 470, 594, 486, 10, ORANGE_DARK);

  // Muzzle, nose and the small round "o" of a cat mid-denial.
  ellipse(428, 574, 138, 96, CREAM);
  polygon([[398, 532], [458, 532], [428, 566]], PINK);
  ring(428, 606, 26, 30, 11, INK);
  ellipse(428, 606, 15, 19, [120, 52, 58]);

  // Huge innocent eyes staring straight at whoever caught it.
  ellipse(326, 432, 70, 86, [255, 255, 255]);
  ellipse(530, 432, 70, 86, [255, 255, 255]);
  ellipse(326, 440, 40, 56, [36, 120, 80]);
  ellipse(530, 440, 40, 56, [36, 120, 80]);
  ellipse(326, 444, 22, 40, INK);
  ellipse(530, 444, 22, 40, INK);
  ellipse(312, 414, 13, 16, [255, 255, 255]);
  ellipse(516, 414, 13, 16, [255, 255, 255]);
  ellipse(342, 470, 7, 9, [255, 255, 255]);
  ellipse(546, 470, 7, 9, [255, 255, 255]);
  // Brows raised high: who, me?
  capsule(256, 336, 326, 318, 11, ORANGE_DARK);
  capsule(326, 318, 394, 306, 11, ORANGE_DARK);
  capsule(462, 306, 530, 318, 11, ORANGE_DARK);
  capsule(530, 318, 600, 336, 11, ORANGE_DARK);

  // Whiskers, stiff with innocence.
  capsule(300, 556, 128, 522, 5, CREAM);
  capsule(300, 584, 122, 584, 5, CREAM);
  capsule(302, 610, 140, 646, 5, CREAM);
  capsule(556, 556, 728, 522, 5, CREAM);
  capsule(556, 584, 734, 584, 5, CREAM);
  capsule(554, 610, 716, 646, 5, CREAM);

  // Right arm reaching down, paw still planted on the glowing key.
  capsule(606, 724, 756, 856, 60, ORANGE);
  ellipse(792, 892, 102, 58, ORANGE);
  ellipse(792, 906, 76, 40, CREAM);
  capsule(742, 862, 740, 896, 7, ORANGE_DARK);
  capsule(788, 856, 788, 892, 7, ORANGE_DARK);
  capsule(834, 862, 838, 896, 7, ORANGE_DARK);
}

// ---- PNG writing, by hand -------------------------------------------
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

function encodePng(): Buffer {
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0; // filter: none
    Buffer.from(px.buffer, y * W * 3, W * 3)
      .copy(raw, y * (1 + W * 3) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// Resolve the output folder without ever creating or deleting the
// grader's shared /output.
function outputDir(): string {
  const fromEnv = process.env.MAKEFUN_OUTPUT_DIR;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  if (existsSync("/output")) return "/output";
  return new URL("./output", import.meta.url).pathname;
}

draw();
const png = encodePng();
writeFileSync(join(outputDir(), "entry.png"), png);
console.log(`entry.png ${W}x${H} ${png.length} bytes`);
