// M8 FX — toon icon atlas (procedural, no image assets).
// Shapes follow v1.1 § 23 drawThirstIcon / drawHungerIcon and drawExclamation,
// redrawn at 128 px per cell with thick dark outlines + flat 2-tone fills.

export const ICON_CELLS = 8;
export const ICON = {
  EXCLAIM: 0,
  THIRST: 1,
  THIRST_CRIT: 2,
  HUNGER: 3,
  HUNGER_CRIT: 4,
};

const INK = '#22160f';
const CELL = 128;

function exclaim(g) {
  // red disc + white "!" (v1.1: rgba(220,30,30,.9), white bold glyph)
  g.lineWidth = 9; g.strokeStyle = INK;
  g.beginPath(); g.arc(64, 64, 46, 0, Math.PI * 2);
  g.fillStyle = '#dc2626'; g.fill(); g.stroke();
  // lower-right shade (2-tone)
  g.save(); g.beginPath(); g.arc(64, 64, 41.5, 0, Math.PI * 2); g.clip();
  g.fillStyle = '#b91c1c'; g.beginPath(); g.arc(78, 80, 44, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#dc2626'; g.beginPath(); g.arc(56, 56, 40, 0, Math.PI * 2); g.fill();
  g.restore();
  // glyph with ink outline
  g.lineJoin = 'round';
  const bar = new Path2D('M56 30 L72 30 L69 74 L59 74 Z');
  g.lineWidth = 8; g.strokeStyle = INK; g.stroke(bar);
  g.fillStyle = '#ffffff'; g.fill(bar);
  g.beginPath(); g.arc(64, 90, 8, 0, Math.PI * 2);
  g.lineWidth = 7; g.stroke(); g.fill();
  // highlight
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.beginPath(); g.ellipse(44, 40, 9, 5, -0.7, 0, Math.PI * 2); g.fill();
}

function drop(g, crit) {
  const fill = crit ? '#e03333' : '#4aaee8';
  const shade = crit ? '#aa1111' : '#2278bb';
  g.save();
  g.translate(64, 66); g.scale(4.4, 4.4);
  const path = new Path2D('M0 -12 C4 -5 7 1 7 5 C7 12 -7 12 -7 5 C-7 1 -4 -5 0 -12 Z');
  g.lineJoin = 'round';
  g.lineWidth = 2.1; g.strokeStyle = INK; g.stroke(path);
  g.fillStyle = fill; g.fill(path);
  g.save(); g.clip(path);
  g.fillStyle = shade; g.beginPath(); g.ellipse(4.5, 7, 7, 7, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = fill; g.beginPath(); g.ellipse(-1.2, 3.2, 7, 7.6, 0, 0, Math.PI * 2); g.fill();
  g.restore();
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.beginPath(); g.ellipse(-2.6, 3, 1.6, 2.6, -0.3, 0, Math.PI * 2); g.fill();
  g.restore();
}

function drumstick(g, crit) {
  const meat = crit ? '#dd3333' : '#c8622a';
  const meatDark = crit ? '#aa1111' : '#8a3a10';
  const bone = crit ? '#ffcccc' : '#f0e0c0';
  g.save();
  g.translate(66, 70); g.scale(3.9, 3.9); g.rotate(-0.6);
  g.lineJoin = 'round';
  const boneShape = () => {
    g.beginPath();
    g.roundRect(-2.5, -1, 5, 10, 2.5);
    g.moveTo(5.5, 10); g.arc(2, 10, 3.5, 0, Math.PI * 2);
    g.moveTo(-0.2, 9); g.arc(-3, 9, 2.8, 0, Math.PI * 2);
  };
  boneShape(); g.lineWidth = 2.3; g.strokeStyle = INK; g.stroke();
  boneShape(); g.fillStyle = bone; g.fill();
  const meatPath = new Path2D(); meatPath.ellipse(0, -8, 9, 10, 0, 0, Math.PI * 2);
  g.lineWidth = 2.3; g.stroke(meatPath);
  g.fillStyle = meat; g.fill(meatPath);
  g.save(); g.clip(meatPath);
  g.fillStyle = meatDark; g.beginPath(); g.ellipse(4, -3, 8, 8, 0.3, 0, Math.PI * 2); g.fill();
  g.fillStyle = meat; g.beginPath(); g.ellipse(-1.5, -9.5, 8.5, 9, 0, 0, Math.PI * 2); g.fill();
  g.restore();
  g.fillStyle = 'rgba(255,215,170,0.85)';
  g.beginPath(); g.ellipse(-3, -11, 2.4, 3.2, -0.4, 0, Math.PI * 2); g.fill();
  g.restore();
}

function critGlow(g) {
  const grad = g.createRadialGradient(64, 64, 20, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,60,60,0.55)');
  grad.addColorStop(1, 'rgba(255,60,60,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, CELL, CELL);
}

/** @returns {HTMLCanvasElement | OffscreenCanvas} */
export function drawIconAtlas() {
  const w = CELL * ICON_CELLS, h = CELL;
  const cv = typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(w, h)
    : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = cv.getContext('2d');
  const cell = (i, fn) => { g.save(); g.translate(i * CELL, 0); fn(); g.restore(); };
  cell(ICON.EXCLAIM, () => exclaim(g));
  cell(ICON.THIRST, () => drop(g, false));
  cell(ICON.THIRST_CRIT, () => { critGlow(g); drop(g, true); });
  cell(ICON.HUNGER, () => drumstick(g, false));
  cell(ICON.HUNGER_CRIT, () => { critGlow(g); drumstick(g, true); });
  return cv;
}
