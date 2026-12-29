// Draws the showcase's photographs, portraits and logos and writes src/showcase/images.ts.
// Run once: `node packages/demo/scripts/render-images.mjs` (needs the Playwright browser of apps/web).
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(new URL("../../../apps/web/package.json", import.meta.url));
const { chromium } = require("@playwright/test");
const browser = await chromium.launch();
const page = await browser.newPage();
const images = await page.evaluate(() => {
  let seed = 11;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const canvas = (w, h) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return [c, c.getContext("2d")];
  };
  const fill = (g, w, h, stops, x1 = 0, y1 = h) => {
    const l = g.createLinearGradient(0, 0, x1, y1);
    stops.forEach(([at, colour]) => {
      l.addColorStop(at, colour);
    });
    g.fillStyle = l;
    g.fillRect(0, 0, w, h);
  };
  const grain = (g, w, h, amount) => {
    const d = g.getImageData(0, 0, w, h);
    for (let i = 0; i < d.data.length; i += 4) {
      const n = (rnd() - 0.5) * amount;
      d.data[i] += n;
      d.data[i + 1] += n;
      d.data[i + 2] += n;
    }
    g.putImageData(d, 0, 0);
  };

  function ridge() {
    const [w, h] = [960, 600];
    const [c, g] = canvas(w, h);
    fill(g, w, h, [
      [0, "#5f7f9f"],
      [0.32, "#a9bcc9"],
      [0.5, "#f0cfae"],
      [0.6, "#f6e3cf"],
    ]);
    const sun = g.createRadialGradient(690, 300, 4, 690, 300, 260);
    sun.addColorStop(0, "rgba(255,246,224,1)");
    sun.addColorStop(0.12, "rgba(255,232,190,.75)");
    sun.addColorStop(1, "rgba(255,220,170,0)");
    g.fillStyle = sun;
    g.fillRect(0, 0, w, h);
    const line = (base, rough, steps) => {
      let pts = [
        [0, base + (rnd() - 0.5) * rough],
        [w, base + (rnd() - 0.5) * rough],
      ];
      let r = rough;
      for (let s = 0; s < steps; s++) {
        const next = [];
        for (let i = 0; i < pts.length - 1; i++) {
          const [a, b] = [pts[i], pts[i + 1]];
          next.push(a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + (rnd() - 0.5) * r]);
        }
        next.push(pts[pts.length - 1]);
        pts = next;
        r *= 0.54;
      }
      return pts;
    };
    const layer = (base, rough, top, bottom, blur) => {
      const pts = line(base, rough, 8);
      g.filter = `blur(${blur}px)`;
      const l = g.createLinearGradient(0, base - rough / 2, 0, base + rough);
      l.addColorStop(0, top);
      l.addColorStop(1, bottom);
      g.fillStyle = l;
      g.beginPath();
      g.moveTo(-20, h + 20);
      pts.forEach(([x, y]) => {
        g.lineTo(x, y);
      });
      g.lineTo(w + 20, h + 20);
      g.fill();
      g.filter = "none";
      return pts;
    };
    layer(330, 130, "#b9b6bd", "#d9cbc3", 2);
    layer(375, 170, "#8d95a6", "#c3bfc4", 1.2);
    const near = layer(440, 190, "#5f6b80", "#aab0bd", 0.6);
    // Snow on the sunny side of the near ridge.
    near.forEach(([x, y], i) => {
      if (i % 2) return;
      g.strokeStyle = `rgba(255,244,230,${0.12 + rnd() * 0.3})`;
      g.lineWidth = 1 + rnd() * 1.6;
      g.beginPath();
      g.moveTo(x, y + 1);
      g.lineTo(x + 6 + rnd() * 22, y + 14 + rnd() * 46);
      g.stroke();
    });
    const field = layer(545, 40, "#e9e4e2", "#b9c1cf", 0.8);
    // Firs, small and dark, in groups.
    for (let i = 0; i < 95; i++) {
      const at = Math.floor(rnd() * field.length);
      const [x, y] = field[at];
      if (Math.sin(x / 70) < 0.05) continue;
      const s = 14 + rnd() * 30;
      g.fillStyle = `rgba(${28 + rnd() * 14},${36 + rnd() * 16},${48 + rnd() * 14},.94)`;
      g.beginPath();
      for (let k = 0; k < 4; k++) {
        const yy = y + 6 - s + (k * s) / 4.4;
        const ww = ((k + 1) * s) / 13;
        g.moveTo(x, yy - s / 6);
        g.lineTo(x - ww, yy + s / 5);
        g.lineTo(x + ww, yy + s / 5);
      }
      g.fill();
    }
    grain(g, w, h, 11);
    return c.toDataURL("image/jpeg", 0.72);
  }

  function party() {
    const [w, h] = [960, 600];
    const [c, g] = canvas(w, h);
    fill(g, w, h, [
      [0, "#1d1412"],
      [0.55, "#3a2219"],
      [1, "#150e0d"],
    ]);
    const glow = g.createRadialGradient(480, 470, 10, 480, 470, 420);
    glow.addColorStop(0, "rgba(255,176,92,.65)");
    glow.addColorStop(1, "rgba(255,140,60,0)");
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);
    // Strings of lights, out of focus.
    for (const [y0, sag, n, size] of [
      [70, 90, 15, 30],
      [150, 60, 12, 22],
      [30, 40, 18, 16],
    ])
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const x = t * w + (rnd() - 0.5) * 26;
        const y = y0 + Math.sin(t * Math.PI) * sag + (rnd() - 0.5) * 12;
        const r = size * (0.7 + rnd() * 0.5);
        const b = g.createRadialGradient(x, y, r * 0.1, x, y, r);
        const a = 0.35 + rnd() * 0.4;
        b.addColorStop(0, `rgba(255,${198 + rnd() * 30},${128 + rnd() * 50},${a})`);
        b.addColorStop(0.82, `rgba(255,190,120,${a * 0.75})`);
        b.addColorStop(1, "rgba(255,180,110,0)");
        g.fillStyle = b;
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.fill();
      }
    // Friends around the table, against the light.
    const person = (x, y, s, tone) => {
      g.fillStyle = tone;
      g.beginPath();
      g.ellipse(x, y, 25 * s, 32 * s, 0, 0, 7);
      g.fill();
      g.beginPath();
      g.moveTo(x - 74 * s, y + 210 * s);
      g.bezierCurveTo(x - 72 * s, y + 70 * s, x - 34 * s, y + 52 * s, x - 11 * s, y + 42 * s);
      g.lineTo(x - 10 * s, y + 20 * s);
      g.lineTo(x + 10 * s, y + 20 * s);
      g.lineTo(x + 11 * s, y + 42 * s);
      g.bezierCurveTo(x + 34 * s, y + 52 * s, x + 72 * s, y + 70 * s, x + 74 * s, y + 210 * s);
      g.fill();
    };
    g.filter = "blur(5px)";
    [150, 330, 640, 820].forEach((x, i) => {
      person(x, 292 + (i % 2) * 16, 1.05, "rgba(66,38,27,.96)");
    });
    g.filter = "blur(2.4px)";
    [40, 240, 735, 930].forEach((x, i) => {
      person(x, 330 + (i % 2) * 22, 1.35, "rgba(33,20,16,.98)");
    });
    g.filter = "none";
    // The candles on the cake.
    for (let i = 0; i < 9; i++) {
      const x = 408 + i * 18;
      const y = 470 + Math.sin(i * 1.7) * 5;
      const f = g.createRadialGradient(x, y, 1, x, y, 26);
      f.addColorStop(0, "rgba(255,250,226,1)");
      f.addColorStop(0.16, "rgba(255,216,132,.95)");
      f.addColorStop(1, "rgba(255,150,60,0)");
      g.fillStyle = f;
      g.fillRect(x - 28, y - 28, 56, 56);
      g.fillStyle = "rgba(255,236,204,.8)";
      g.fillRect(x - 1.6, y + 6, 3.2, 26);
    }
    g.filter = "blur(1px)";
    g.fillStyle = "#c99a72";
    g.beginPath();
    g.ellipse(480, 506, 104, 14, 0, 0, 7);
    g.fill();
    fillRect(g, 376, 506, 208, 58, "#8a5a3c");
    g.fillStyle = "#8a5a3c";
    g.beginPath();
    g.ellipse(480, 564, 104, 14, 0, 0, 7);
    g.fill();
    g.filter = "none";
    fillRect(g, 0, 574, w, 30, "rgba(20,12,10,.8)");
    grain(g, w, h, 16);
    return c.toDataURL("image/jpeg", 0.72);
  }
  function fillRect(g, x, y, w, h, colour) {
    g.fillStyle = colour;
    g.fillRect(x, y, w, h);
  }

  /** A head and shoulders in soft side light, out of focus behind. */
  function portrait({ back, back2, skin, shade, hair, cloth, long }) {
    const s = 192;
    const [c, g] = canvas(s, s);
    fill(
      g,
      s,
      s,
      [
        [0, back],
        [1, back2],
      ],
      s,
      s,
    );
    g.filter = "blur(9px)";
    for (let i = 0; i < 7; i++) {
      g.fillStyle = `rgba(255,255,255,${0.05 + rnd() * 0.12})`;
      g.beginPath();
      g.arc(rnd() * s, rnd() * s * 0.7, 12 + rnd() * 22, 0, 7);
      g.fill();
    }
    g.filter = "blur(1.1px)";
    if (long) {
      g.fillStyle = hair;
      g.beginPath();
      g.moveTo(54, 82);
      g.bezierCurveTo(50, 18, 142, 18, 139, 82);
      g.bezierCurveTo(144, 122, 146, 140, 138, 158);
      g.lineTo(56, 158);
      g.bezierCurveTo(47, 140, 49, 122, 54, 82);
      g.fill();
    }
    const cl = g.createLinearGradient(20, 0, 172, 0);
    cl.addColorStop(0, cloth[0]);
    cl.addColorStop(1, cloth[1]);
    g.fillStyle = cl;
    g.beginPath();
    g.moveTo(8, 200);
    g.bezierCurveTo(14, 156, 56, 148, 78, 142);
    g.lineTo(114, 142);
    g.bezierCurveTo(138, 148, 178, 156, 184, 200);
    g.fill();
    const sk = g.createLinearGradient(66, 0, 130, 0);
    sk.addColorStop(0, skin);
    sk.addColorStop(1, shade);
    g.fillStyle = shade;
    g.beginPath();
    g.moveTo(80, 110);
    g.lineTo(80, 143);
    g.quadraticCurveTo(96, 160, 112, 143);
    g.lineTo(112, 110);
    g.fill();
    g.fillStyle = sk;
    g.beginPath();
    g.moveTo(63, 78);
    g.bezierCurveTo(62, 40, 130, 40, 129, 78);
    g.bezierCurveTo(129, 108, 114, 130, 96, 131);
    g.bezierCurveTo(78, 130, 63, 108, 63, 78);
    g.fill();
    // Features, only as soft shadow.
    g.filter = "blur(1.6px)";
    g.fillStyle = "rgba(40,20,14,.55)";
    for (const x of [82, 110]) {
      g.beginPath();
      g.ellipse(x, 84, 4.6, 2.6, 0, 0, 7);
      g.fill();
      g.fillRect(x - 7, 74, 14, 2.4);
    }
    g.fillStyle = "rgba(70,30,20,.26)";
    g.beginPath();
    g.ellipse(98, 98, 4.5, 8, 0, 0, 7);
    g.fill();
    g.fillStyle = "rgba(120,44,40,.55)";
    g.beginPath();
    g.ellipse(96, 112, 10, 2.6, 0, 0, 7);
    g.fill();
    g.filter = "blur(1px)";
    g.fillStyle = hair;
    g.beginPath();
    g.moveTo(60, 84);
    g.bezierCurveTo(52, 26, 140, 26, 132, 84);
    g.bezierCurveTo(128, 62, 118, 56, long ? 92 : 104, long ? 52 : 58);
    g.bezierCurveTo(82, 58, 66, 60, 60, 84);
    g.fill();
    g.filter = "none";
    grain(g, s, s, 9);
    return c.toDataURL("image/jpeg", 0.8);
  }

  function logo(draw) {
    const [c, g] = canvas(96, 96);
    draw(g);
    return c.toDataURL("image/png");
  }
  const box = (g, colour) => fillRect(g, 0, 0, 96, 96, colour);
  return {
    ridge: ridge(),
    party: party(),
    mara: portrait({
      back: "#c9cfc6",
      back2: "#8f9b93",
      skin: "#edc7a9",
      shade: "#c8967a",
      hair: "#5a3826",
      cloth: ["#7d2f33", "#5a2226"],
      long: true,
    }),
    ravi: portrait({
      back: "#b9c4cf",
      back2: "#76838f",
      skin: "#b27a55",
      shade: "#85553a",
      hair: "#1d1715",
      cloth: ["#2f3c4c", "#1e2733"],
      long: false,
    }),
    aiko: portrait({
      back: "#e2d6c7",
      back2: "#b09f8c",
      skin: "#f0cfb1",
      shade: "#cf9f80",
      hair: "#1c1819",
      cloth: ["#f1ede6", "#cfc8bd"],
      long: true,
    }),
    logoMargins: logo((g) => {
      box(g, "#26221c");
      g.fillStyle = "#fffdf8";
      g.font = "58px Georgia, serif";
      g.textAlign = "center";
      g.fillText("M", 48, 68);
    }),
    logoRail: logo((g) => {
      box(g, "#14202b");
      g.strokeStyle = "#ffffff";
      g.lineWidth = 8;
      g.lineCap = "round";
      g.lineJoin = "round";
      g.beginPath();
      g.moveTo(16, 68);
      g.lineTo(40, 30);
      g.lineTo(54, 52);
      g.lineTo(62, 40);
      g.lineTo(80, 68);
      g.stroke();
    }),
    logoBoardwalk: logo((g) => {
      box(g, "#ffffff");
      g.fillStyle = "#171717";
      [20, 42, 64].forEach((y, i) => {
        g.fillRect(16 + i * 8, y, 48, 12);
      });
    }),
    logoHarbour: logo((g) => {
      box(g, "#3c4a45");
      g.fillStyle = "#ffffff";
      g.beginPath();
      g.arc(48, 52, 24, Math.PI, 0);
      g.fill();
      g.fillRect(18, 60, 60, 7);
    }),
  };
});
await browser.close();
const out = `// Drawn by scripts/render-images.mjs. Do not edit by hand.\nexport const IMAGES = {\n${Object.entries(
  images,
)
  .map(([k, v]) => `  ${k}:\n    "${v}",\n`)
  .join("")}} as const;\n`;
writeFileSync(fileURLToPath(new URL("../src/showcase/images.ts", import.meta.url)), out);
if (process.argv[2])
  for (const [k, v] of Object.entries(images)) {
    writeFileSync(
      `${process.argv[2]}/${k}.${v.includes("jpeg") ? "jpg" : "png"}`,
      Buffer.from(v.split(",")[1], "base64"),
    );
  }
