import Phaser from 'phaser';
import type { UnitView } from '../types';
import { UNIT_SCALE, playRandom, unitOriginY, unitScale } from './assets';
import type { WorldLabels } from '../ui/world-labels';
import { esc } from '../format';
import { t, tr } from '../i18n';
import { CAMP, type Point } from './layout';
import { NO_OFFSET } from './parts';
import { lowGraphics } from '../prefs';
import { bakeGraphics } from './Bake';

// Soldiers wait in front of the castle around a camp fire, a group for each unit type (the groups sit round the fire in the order of
// the list), all turned toward the flames. Shield bearers always keep their shield raised (Warrior_Guard); swordsmen are Warfare's Swordsman.

interface Look { anim: string; scale: number }

const LOOKS: Record<string, Look> = {
  okcu: { anim: 'archer-idle', scale: UNIT_SCALE },
  mizrakci: { anim: 'lancer-idle', scale: UNIT_SCALE },
  kilicli: { anim: 'swordsman-idle', scale: unitScale('kilicli') },
  kalkanli: { anim: 'warrior-guard', scale: UNIT_SCALE },
  kesis: { anim: 'monk-idle', scale: UNIT_SCALE },
  mancinik: { anim: 'mancinik-idle', scale: unitScale('mancinik') },
  suvari: { anim: 'suvari-idle', scale: unitScale('suvari') },
};
const BLOCK_ORDER = ['okcu', 'mancinik', 'kesis', 'mizrakci', 'kilicli', 'kalkanli', 'suvari'];
const FALLBACK: Look = { anim: 'pawn-idle', scale: UNIT_SCALE };

const COLS = 2;
const ROWS = 2;
const PER_BLOCK = COLS * ROWS;
const GAP_X = 22, GAP_Y = 20;
/** At the gate: px between the groups along the wall, and how fast (px a second) the soldiers walk there from the fire. */
const MUSTER_GAP = 52, MUSTER_SPEED = 170;

export class Soldiers {
  private blocks = new Map<string, Phaser.GameObjects.Sprite[]>();
  private fire: Phaser.GameObjects.GameObject[] = [];

  debugSprites(): Phaser.GameObjects.Sprite[] { return [...this.blocks.values()].flat(); }

  /** <paramref name="off"/>: where this castle's corner is; <paramref name="key"/> keeps the signs of several castles apart. */
  constructor(private readonly scene: Phaser.Scene, private readonly labels: WorldLabels,
    private readonly off: Point = NO_OFFSET, private readonly key = '',
    private readonly k: (key: string) => string = (key) => key) {
    this.buildFire();
  }

  destroy(): void {
    for (const sprites of this.blocks.values()) for (const s of sprites) s.destroy();
    this.labels.remove(`camp:${this.key}`);
    this.blocks.clear();
    for (const o of this.fire) o.destroy();
    this.fire = [];
  }

  /** The camp fire: ash and stones, two logs, the animated flames, embers, a thin smoke and a faint glow. */
  private buildFire(): void {
    const x = CAMP.x + this.off.x, y = CAMP.y + this.off.y;
    // Painted once into a texture (a Graphics object would be re-triangulated every frame: some 3000 path commands).
    const g = bakeGraphics(this.scene, { x: x - 52, y: y - 20, w: 104, h: 48 }, (g) => {
      g.fillStyle(0x2b2018, 0.55).fillEllipse(x, y + 2, 64, 26);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const px = x + Math.cos(a) * 30, py = y + 2 + Math.sin(a) * 12;
        g.fillStyle(0x4a4f57, 1).fillEllipse(px, py + 1, 14, 9);
        g.fillStyle(0x9aa3ac, 1).fillEllipse(px, py - 1, 12, 7);
        g.fillStyle(0xc9d0d6, 1).fillEllipse(px - 2, py - 2, 5, 3);
      }
      g.lineStyle(7, 0x4b2e1a, 1).lineBetween(x - 20, y + 5, x + 16, y - 3).lineBetween(x + 20, y + 5, x - 14, y - 4);
      g.lineStyle(3, 0x7a4c2a, 1).lineBetween(x - 20, y + 4, x + 16, y - 4).lineBetween(x + 20, y + 4, x - 14, y - 5);
    }, y - 1);
    const glow = this.scene.add.ellipse(x, y - 4, 190, 100, 0xffa63a, 0.09).setDepth(y - 2);
    this.scene.tweens.add({ targets: glow, alpha: 0.17, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    // Two flames out of step (a big one and a smaller one in front) that flicker in height, embers that drift up, and a thin smoke over them.
    const tongues: [number, number, number, number, number][] = [[0, 4, 1.7, 1, 0], [7, 6, 1.05, 1.3, 3]];
    const flames = tongues.map(([dx, dy, scale, speed, start], i) => {
      const f = this.scene.add.sprite(x + dx, y + dy, 'campfire').setOrigin(0.5, 0.97).setScale(scale).setDepth(y + 1 + i * 0.01);
      f.play({ key: 'campfire', startFrame: start });
      f.anims.timeScale = speed;
      this.scene.tweens.add({ targets: f, scaleY: scale * 1.14, scaleX: scale * 0.94, duration: 260 + i * 90, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
      return f;
    });
    const embers = !lowGraphics() && this.scene.textures.exists('kf-spark') ? this.scene.add.particles(x, y - 14, 'kf-spark', {
      lifespan: { min: 800, max: 1500 }, frequency: 220, speedY: { min: -52, max: -28 }, speedX: { min: -14, max: 14 },
      scale: { start: 0.9, end: 0.1 }, alpha: { start: 1, end: 0 }, tint: [0xffe27a, 0xffa63a, 0xff7a2a], blendMode: 'ADD',
    }).setDepth(y + 2) : null;
    const smoke = !lowGraphics() && this.scene.textures.exists('kf-puff') ? this.scene.add.particles(x, y - 46, 'kf-puff', {
      lifespan: { min: 1800, max: 2600 }, frequency: 520, speedY: { min: -22, max: -12 }, speedX: { min: 4, max: 14 },
      scale: { start: 0.5, end: 1.6 }, alpha: { start: 0.32, end: 0 }, tint: 0xb9b0a6,
    }).setDepth(y + 3) : null;
    this.fire = [g, glow, ...flames, ...(embers ? [embers] : []), ...(smoke ? [smoke] : [])];
  }

  /** Where the soldiers have gone to meet an enemy at the gate (scene px, behind the wall), and which way (x) is into the castle; null: at the fire. */
  private musterAt: { x: number; y: number; inward: number } | null = null;
  private lastUnits: UnitView[] = [];

  /** Where the soldiers stand behind the gate when they have gone there (the battle replay's defenders come out from here), or null. */
  get mustered(): Point | null { return this.musterAt ? { x: this.musterAt.x, y: this.musterAt.y } : null; }

  /**
   * An enemy army is at the gate (or gone): the soldiers walk from the fire to just behind the gate in the wall and line up along it, facing out (or
   * walk back to the fire). Only the picture: the server decides who fights.
   */
  muster(at: { x: number; y: number; inward: number } | null): void {
    const same = at && this.musterAt && Math.hypot(at.x - this.musterAt.x, at.y - this.musterAt.y) < 1;
    if (same || (!at && !this.musterAt)) return;
    this.musterAt = at;
    this.sync(this.lastUnits);
  }

  sync(units: UnitView[]): void {
    this.lastUnits = units;
    const ids = [...BLOCK_ORDER.filter((id) => units.some((u) => u.id === id)),
      ...units.map((u) => u.id).filter((id) => !BLOCK_ORDER.includes(id))];
    const m = this.musterAt;
    ids.forEach((id, i) => {
      const unit = units.find((u) => u.id === id)!;
      // Round the fire, the first group at the bottom left, going round; at the gate a group beside the other along the wall.
      const angle = Math.PI * 0.75 + (i / Math.max(ids.length, 1)) * Math.PI * 2;
      this.syncBlock(id, unit.soldiers, m ? { x: m.x, y: m.y + (i - (ids.length - 1) / 2) * MUSTER_GAP } : {
        x: CAMP.x + Math.cos(angle) * CAMP.rx + this.off.x,
        y: CAMP.y + Math.sin(angle) * CAMP.ry + this.off.y,
      });
    });
    // One sign for the whole camp (a sign for each group ran into the others): the counts of every type, and the people being armed.
    const rows = ids.map((id) => units.find((u) => u.id === id)!).filter((u) => u.soldiers > 0).map((u) => `<span><b>${esc(tr(u.name))}</b> ${u.soldiers}</span>`);
    const arming = units.reduce((n, u) => n + u.arming, 0);
    if (arming > 0) rows.push(`<span><i class="ico ico-sword"></i> ${t('Kuşanıyor')} <b>${arming}</b></span>`);
    for (const id of this.blocks.keys()) this.labels.remove(`soldiers:${this.key}${id}`);
    this.labels.remove(`arming:${this.key}`);
    // The sign stands over the soldiers themselves (the middle of the groups, just above the highest head), not over the fire: with two or
    // three groups round the fire the old place over its middle was empty ground, the sign hung there next to the flames.
    // (over the group furthest back, the head of the camp: the middle of all of them is the fire itself when they stand on either side of it)
    let signAt = { x: CAMP.x + this.off.x, y: CAMP.y - CAMP.ry - 72 + this.off.y }, best = Infinity;
    for (const sprites of this.blocks.values()) {
      const live = sprites.filter((sp) => sp.active);
      if (!live.length) continue;
      const top = Math.min(...live.map((sp) => sp.y - sp.displayHeight * 0.36));
      if (top < best) { best = top; signAt = { x: live.reduce((a, sp) => a + sp.x, 0) / live.length, y: top - 4 }; }
    }
    if (rows.length > 0)
      this.labels.set(`camp:${this.key}`, {
        x: signAt.x, y: signAt.y, anchor: 'bottom', minZoom: 0.6, cls: 'wl-small',
        html: `<div class="wl-sign camp-sign">${rows.join('')}</div>`,
      });
    else this.labels.remove(`camp:${this.key}`);
  }

  private syncBlock(id: string, count: number, centre: Point): void {
    const look = LOOKS[id] ?? FALLBACK;
    const sprites = this.blocks.get(id) ?? [];
    const shown = Math.min(count, PER_BLOCK);

    while (sprites.length > shown) sprites.pop()!.destroy();
    while (sprites.length < shown) {
      const sprite = this.scene.add.sprite(0, 0, this.k(look.anim))
        .setScale(look.scale)
        .setOrigin(0.5, unitOriginY(look.anim))
        .setAlpha(0);
      playRandom(sprite, this.k(look.anim), 4);
      this.scene.tweens.add({ targets: sprite, alpha: 1, duration: 400 });
      sprites.push(sprite);
    }
    this.blocks.set(id, sprites);

    // A little crowd: rows of three; everybody faces the flames (at the gate: out of it).
    const fireX = CAMP.x + this.off.x, m = this.musterAt;
    sprites.forEach((s, i) => {
      const row = Math.floor(i / COLS), col = i % COLS;
      const x = centre.x + (col - (COLS - 1) / 2) * GAP_X + (row % 2) * 7;
      const y = centre.y + (row - (ROWS - 1) / 2) * GAP_Y;
      const flip = m ? m.inward > 0 : x > fireX + 4;
      if (s.getData('goalX') === x && s.getData('goalY') === y) { if (!(s.getData('move') as Phaser.Tweens.Tween | undefined)?.isPlaying()) s.setFlipX(flip); return; }
      s.setData('goalX', x).setData('goalY', y);
      const d = Math.hypot(x - s.x, y - s.y);
      (s.getData('move') as Phaser.Tweens.Tween | undefined)?.stop();
      if (!s.getData('placed') || d < 4) { s.setData('placed', true).setPosition(x, y).setDepth(y).setFlipX(flip); return; } // (a new one, or a step: put there)
      // walks there (to the gate or back to the fire), running, and stands in its idle pose
      const run = this.k(look.anim.replace(/-(idle|guard)$/, '-run'));
      if (this.scene.anims.exists(run)) s.play(run);
      s.setFlipX(x < s.x);
      s.setData('move', this.scene.tweens.add({ targets: s, x, y, duration: (d / MUSTER_SPEED) * 1000, onUpdate: () => s.setDepth(s.y),
        onComplete: () => { if (!s.active) return; s.setFlipX(flip); playRandom(s, this.k(look.anim), 4); } }));
    });
  }
}
