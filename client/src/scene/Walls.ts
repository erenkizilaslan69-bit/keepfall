import Phaser from 'phaser';
import type { Corner, PlayerColor } from '../types';
import { colorKey } from './assets';
import { TILE, type Point } from './layout';
import { MAP_SCALE } from './mapscale';
import { GatePaving } from './Roads';
import { CourtyardFloor } from './CourtyardFloor';
import { FEATURE_BIG_TOWERS } from '../features';

// The wall around a castle's region (16×12 tiles), on the region's edge so every building and worker is inside. It is only a picture of the
// castle's wall level (the server decides the level): 1 a wooden fence, 2 a stone wall, 3 a thick stone wall with towers. The road leaves
// the region sideways at the castle's gate height (west castles: east side, east castles: west side), and that is where the wall has its gate;
// armies and people go through it. Everything is baked once into one texture per region (and re-baked when the level changes);
// the towers are sprites of the pack, in the owner's colour.
//
// The stone is the elevation tileset of Tiny Swords' CC0 "old version" (public/cc0), cut into a cobbled top and a stone face; the fence is
// drawn in code in the pack's colours (the pack has none).

export const REGION_W = 16 * TILE, REGION_H = 12 * TILE;
/** Height (px, region-local) of the gate in the side wall: where the road leaves the castle. */
export const GATE_Y = 452 * MAP_SCALE;
const GATE_HALF = 40;
const DEPTH_WALL = -60_000;
/** The side wall with the gate stands this far inside the region's edge: the north-south road runs along that edge and the wall must not lie on it. */
const GATE_SIDE_INSET = 40;

const OUTLINE = 0x141a2b;
const FENCE = { dark: 0x4a2f1b, mid: 0x8a5a34, light: 0xb07a48 };

/** Frames cut out of the elevation sheet (the lower group of the sheet: a cobbled top, and the stone face under it). */
export const WALL_SHEET = 'wall-elev';
export const WALL_TOP = 'wall-top', WALL_FACE = 'wall-face';

const FRAMES: [string, number, number, number, number][] = [[WALL_TOP, 10, 264, 168, 48], [WALL_FACE, 6, 324, 176, 48]];

export function cutWallFrames(scene: Phaser.Scene): void {
  const tex = scene.textures.get(WALL_SHEET);
  for (const [name, x, y, w, h] of FRAMES) if (!tex.has(name)) tex.add(name, 0, x, y, w, h);
}

/** Sizes by level: scale of the stone pieces and the tower scale. */
const STONE = { 2: { scale: 0.42, tower: 0.5 }, 3: { scale: 0.55, tower: 0.62 } } as const;
/**
 * The corner towers at the pack's own pixel size (×1: a whole multiple, so its pixels stay square; the body ~100 px wide, ~183 px tall, the old ones
 * ×0.62). Each sits in its corner with its outer side on the wall's outer line (the north-south road passes just outside the gate side's line).
 * FEATURE_BIG_TOWERS off: the old towers.
 */
const BIG_TOWER = 1;
/** Half the tower's stone body, as a share of its picture's width (the picture has a margin: the body is x 12..115 of 128). */
const TOWER_BODY = 0.39;

export class WallRing {
  private level = 0;
  private fallen = false;
  private rt: Phaser.GameObjects.RenderTexture | null = null;
  private towers: Phaser.GameObjects.Image[] = [];
  private readonly paving: GatePaving;
  private floor: CourtyardFloor | null = null;

  /**
   * `origin`: the region's top-left corner in scene pixels. `corner`: which corner of the map the region is in (decides which side the gate is on).
   * `color`: the owner's colour; `own`: our colour (whose images have plain keys).
   */
  constructor(private readonly scene: Phaser.Scene, private readonly origin: Point, private readonly corner: Corner,
    private readonly color: PlayerColor, private readonly own: PlayerColor) {
    this.paving = new GatePaving(scene, origin, this.gateOnEast, `${corner}-${color}`, GATE_Y, 512 * MAP_SCALE, REGION_W);
  }

  /** The gate is on the east side for the western regions, on the west side for the eastern ones. */
  private get gateOnEast(): boolean { return this.corner === 'northWest' || this.corner === 'southWest'; }

  private get sheet(): string { return WALL_SHEET; }

  setLevel(level: number): void {
    level = Math.max(1, Math.min(3, Math.floor(level)));
    if (level === this.level) return;
    this.level = level;
    this.destroy();
    cutWallFrames(this.scene);
    this.paving.setLevel(level); // a strong wall has a paved way to its gate
    this.floor ??= new CourtyardFloor(this.scene, this.origin, this.gateOnEast, `${this.corner}-${this.color}`); // the yard inside (painted once)
    const rt = this.scene.add.renderTexture(this.origin.x, this.origin.y, REGION_W, REGION_H).setOrigin(0).setDepth(DEPTH_WALL);
    this.rt = rt;
    const g = this.scene.make.graphics({ x: 0, y: 0 }, false);
    if (level === 1) this.fence(g); else this.stone(rt, g, level as 2 | 3);
    rt.draw(g, 0, 0);
    g.destroy();
  }

  /**
   * The gate in the side wall, where a siege is fought (scene pixels): the middle of the opening on the wall's line, and which way (x, -1 or 1) is
   * into the castle. `half`: half the opening's height; `body`: how far in from the line the wall's stone reaches (with a soldier's half width).
   */
  gate(): { x: number; y: number; inward: number; half: number; body: number } {
    const east = this.gateOnEast;
    return { x: this.origin.x + (east ? REGION_W - 4 - GATE_SIDE_INSET : 4 + GATE_SIDE_INSET), y: this.origin.y + GATE_Y, inward: east ? -1 : 1, half: GATE_HALF, body: 56 };
  }

  /** The yard inside the wall (scene px), its stone included: a point in here is on the wall or behind it. */
  inside(): { left: number; right: number; top: number; bottom: number } {
    const east = this.gateOnEast, o = this.origin;
    return { left: o.x + 4 + (east ? 0 : GATE_SIDE_INSET), right: o.x + REGION_W - 4 - (east ? GATE_SIDE_INSET : 0), top: o.y + 4, bottom: o.y + REGION_H - 4 };
  }

  get isFallen(): boolean { return this.fallen; }

  /**
   * A marching column keeps off the wall: is `p` (scene px, a soldier's feet) on it or on a tower, near enough that the soldier's body would stand on it,
   * or does the step from `from` (the column's own line, on the road) to `p` go through the wall anywhere but the gate? The stone wall's lines (the fence
   * stands about where they are); the towers are their sprites' feet. Walking past in front of a tower is fine (the soldier is drawn in front of it by
   * its feet), on or in it is not.
   */
  blocks(p: Point, from: Point): boolean {
    const east = this.gateOnEast, o = this.origin;
    const L = o.x + 4 + (east ? 0 : GATE_SIDE_INSET), R = o.x + REGION_W - 4 - (east ? GATE_SIDE_INSET : 0), T = o.y + 4, B = o.y + REGION_H - 4;
    const gateX = east ? R : L, gateY = o.y + GATE_Y;
    const inGate = (q: Point) => Math.abs(q.y - gateY) < GATE_HALF - 6 && Math.abs(q.x - gateX) < 70;
    // the stone: the side walls a strip about 33 px wide inside their line (a soldier is about 36 px wide: its feet keep BODY px off), the north wall's
    // top and face about 53 px below its line, the south wall's face above its line
    const BODY = 20, OUT = 6, SIDE = 36, NORTH = 58, SOUTH = 40;
    const onSide = p.y > T - OUT && p.y < B + OUT && ((p.x > L - BODY && p.x < L + SIDE + BODY) || (p.x > R - SIDE - BODY && p.x < R + BODY));
    const onRow = p.x > L - BODY && p.x < R + BODY && ((p.y > T - OUT && p.y < T + NORTH) || (p.y > B - SOUTH && p.y < B + OUT));
    if ((onSide || onRow) && !inGate(p)) return true;
    // a tower's foot: its stone body across, its round base (about a fifth of its height) deep; in front of it (south) is free
    for (const t of this.towers) {
      if (!t.active) continue;
      const big = t.displayWidth > 100, half = t.displayWidth * (big ? TOWER_BODY - 0.03 : 0.3) + BODY, deep = Math.max(46, t.displayHeight * 0.22);
      if (Math.abs(p.x - t.x) < half && p.y > t.y - deep && p.y < t.y + 10) return true;
    }
    const inside = (q: Point) => q.x > L && q.x < R && q.y > T && q.y < B;
    return inside(p) !== inside(from) && !inGate(p) && !inGate(from);
  }

  /**
   * The castle has fallen: the wall goes sooty grey and every tower is a ruin (its top broken off, dark, with dust; Effects.ruin, the same as the
   * castle's), standing where it stood: a ruined tower still blocks the way.
   */
  ruin(fx?: { dust(x: number, y: number, scale: number, tint: number): void; ruin?(image: Phaser.GameObjects.Image, restScale: number): void }): void {
    if (this.fallen) return;
    this.fallen = true;
    this.rt?.setAlpha(1).setTint(0x6f6a68); // solid, sooty stone; never see-through
    this.floor?.ruin();
    for (const t of this.towers) {
      fx?.dust(t.x, t.y - t.displayHeight * 0.2, 1.6, 0x8a7a66);
      if (fx?.ruin) fx.ruin(t, t.scaleY); else t.setTint(0x6f6a68);
    }
  }

  destroy(): void {
    this.rt?.destroy();
    this.rt = null;
    for (const t of this.towers) t.destroy();
    this.towers = [];
  }

  // ---- level 1: a wooden fence -------------------------------------------------------------------------------------------------------

  private fence(g: Phaser.GameObjects.Graphics): void {
    const east = this.gateOnEast;
    const L = 16 + (east ? 0 : GATE_SIDE_INSET), R = REGION_W - 16 - (east ? GATE_SIDE_INSET : 0), T = 40, B = REGION_H - 14;
    const gate = [GATE_Y - GATE_HALF, GATE_Y + GATE_HALF];
    const rail = (x1: number, y1: number, x2: number, y2: number) => {
      for (const dy of [-20, -9]) {
        g.lineStyle(6, FENCE.dark, 1).lineBetween(x1, y1 + dy, x2, y2 + dy);
        g.lineStyle(3, FENCE.mid, 1).lineBetween(x1, y1 + dy, x2, y2 + dy);
      }
    };
    const post = (x: number, y: number) => {
      g.fillStyle(FENCE.dark, 1).fillRect(x - 4, y - 30, 9, 34);
      g.fillStyle(FENCE.mid, 1).fillRect(x - 3, y - 30, 6, 32);
      g.fillStyle(FENCE.light, 1).fillRect(x - 3, y - 30, 2, 32);
      g.fillStyle(FENCE.dark, 1).fillRect(x - 4, y - 33, 9, 4); // a sharpened top
    };
    rail(L, T, R, T);
    rail(L, B, R, B);
    // the side with the gate has an opening; the other side is whole
    const gateX = east ? R : L, solidX = east ? L : R;
    rail(solidX, T, solidX, B);
    rail(gateX, T, gateX, gate[0]);
    rail(gateX, gate[1], gateX, B);
    for (let x = L; x <= R; x += 22) { post(x, T); post(x, B); }
    for (let y = T; y <= B; y += 22) {
      post(solidX, y);
      if (y < gate[0] - 6 || y > gate[1] + 6) post(gateX, y);
    }
    post(gateX, gate[0]); post(gateX, gate[1]); // the gate posts, a little taller
    g.fillStyle(FENCE.dark, 1).fillRect(gateX - 6, gate[0] - 40, 13, 14).fillRect(gateX - 6, gate[1] - 40, 13, 14);
  }

  // ---- levels 2 and 3: a stone wall (3 is thicker and has towers) --------------------------------------------------------------------

  private stone(rt: Phaser.GameObjects.RenderTexture, g: Phaser.GameObjects.Graphics, level: 2 | 3): void {
    const { scale, tower } = STONE[level];
    const topH = 48 * scale, faceH = 48 * scale, pieceW = 168 * scale;
    const band = topH + faceH;
    const side = 60 * scale * 0.5; // the side walls show only the cobbled top, as a strip
    const east = this.gateOnEast;
    const L = 4 + (east ? 0 : GATE_SIDE_INSET), R = REGION_W - 4 - (east ? GATE_SIDE_INSET : 0), T = 4, B = REGION_H - 4;
    const gate = [GATE_Y - GATE_HALF, GATE_Y + GATE_HALF];
    const piece = (key: string, x: number, y: number, w: number, h: number) => {
      const img = this.scene.make.image({ key: this.sheet, frame: key }, false).setOrigin(0).setDisplaySize(w, h);
      rt.draw(img, x, y);
      img.destroy();
    };
    const row = (x0: number, x1: number, yTop: number) => { // a horizontal stretch of wall: cobbled top, stone face under it
      for (let x = x0; x < x1; x += pieceW) {
        const w = Math.min(pieceW, x1 - x);
        piece(WALL_TOP, x, yTop, w, topH);
        piece(WALL_FACE, x, yTop + topH, w, faceH);
      }
    };
    const column = (x: number, y0: number, y1: number) => { // a vertical stretch: the cobbled top seen from above
      for (let y = y0; y < y1; y += topH + 2) piece(WALL_TOP, x, y, side * 2, Math.min(topH + 2, y1 - y));
      // an outline along the two long edges only: a box round the stretch showed as a black frame at its ends, round the towers
      g.lineStyle(2, OUTLINE, 1).lineBetween(x, y0, x, y1).lineBetween(x + side * 2, y0, x + side * 2, y1);
    };
    row(L, R, T);                    // north
    row(L, R, B - band);             // south
    const sideX = (onEast: boolean) => (onEast ? R - side * 2 : L);
    column(sideX(!east), T + band, B - band);                       // the whole side (no gate)
    column(sideX(east), T + band, gate[0]);                         // the gate side, above the gate…
    column(sideX(east), gate[1], B - band);                         // …and below it
    // dark line along the outside of the rows, so the wall reads against the grass
    g.lineStyle(2, OUTLINE, 0.9).lineBetween(L, T, R, T).lineBetween(L, B, R, B);

    // towers: the corners, and (level 3) either side of the gate; level 2 has two stone posts at the gate
    const gx = east ? R - side : L + side;
    const plainKey = colorKey(this.color, this.own, 'tower');
    const key = plainKey;
    const put = (x: number, baseY: number, towerScale: number = tower) => {
      if (!this.scene.textures.exists(key)) return;
      const img = this.scene.add.image(this.origin.x + x, this.origin.y + baseY, key).setOrigin(0.5, 0.92).setScale(towerScale).setDepth(this.origin.y + baseY);
      this.towers.push(img);
    };
    // big: the body's outer side on the wall's outer line (the gate side's road passes just outside it), the foot on the wall's corner
    const inset = FEATURE_BIG_TOWERS ? 128 * BIG_TOWER * TOWER_BODY : 26;
    const cornerTower = (x: number, y: number) => put(x, y, FEATURE_BIG_TOWERS ? BIG_TOWER : tower);
    if (level === 3) {
      cornerTower(L + inset, T + band + 8); cornerTower(R - inset, T + band + 8);
      cornerTower(L + inset, B - 4); cornerTower(R - inset, B - 4);
      // the gate towers stand off the road: the north one just above it, the south one far enough down that its body does not cover the opening
      put(gx, gate[0] - 2, 0.55); put(gx, gate[1] + 128, 0.55);
    } else {
      piece(WALL_TOP, gx - 14, gate[0] - topH, 28, topH); piece(WALL_FACE, gx - 14, gate[0], 28, faceH);
      piece(WALL_TOP, gx - 14, gate[1], 28, topH); piece(WALL_FACE, gx - 14, gate[1] + topH, 28, faceH);
    }
  }
}
