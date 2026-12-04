import Phaser from 'phaser';
import type { ArmyView, Rect, ScoutReportView, SpectatorCastleView, SpectatorStateView, BattleStartedView, BuildingType, BuildingView, CastleView, MapLayoutView, MapStateView, PlayerColor, RegionView, RoomView, Vec } from '../types';
import { guarded, reportError } from '../error-report';
import type { Minimap } from '../minimap';
import type { Anchor, Target } from '../ui/windows';
import type { WorldLabels } from '../ui/world-labels';
import { COLOR_CSS, esc } from '../format';
import { t, tr } from '../i18n';
import { makeCampfire } from './NewUnits';
import { Lord } from './Lord';
import { sfx } from '../audio';
import { hearing } from './hearing';
import { kingdomBanner } from './Banners';
import { createAnimations, playFrom, loadSpectatorAssets, preloadAssets } from './assets';
import { CAMP, CASTLE, GATE, SITES, TILE, TILE_ART, WORLD_HEIGHT, WORLD_WIDTH, signSpot } from './layout';
import { MAP_SCALE } from './mapscale';
import { reducedEffects } from '../prefs';
import { distanceToSegment, seeded, setWorldOrigin, toTiles, toWorld } from './world';
import { NO_OFFSET, buildingSign, setShadeHook, sign } from './parts';
import { RegionDisplay } from './RegionDisplay';
import { SiteLayer } from './Sites';
import { scoutSignHtml } from '../ui/scout-report';
import { BattlePlayer } from './BattlePlayer';
import { Effects } from './Effects';
import { Chimneys } from './Chimneys';
import { pulse } from '../ui/transitions';
import { drawBuilding } from './BuildingArt';
import { Fog } from './Fog';
import { DebugLayer } from './DebugLayer';
import { setTraceClock, trace } from '../debug-trace';
import { Movers } from './Movers';
import { Soldiers } from './Soldiers';
import { Terrain } from './Terrain';
import { bakeRoads, placeSignposts } from './Roads';
import { MapProps } from './MapProps';
import { WallRing } from './Walls';
import { Workers } from './Workers';
import { isTouch } from '../ui/input-mode';

const MAX_ZOOM = 1.5;
/** Open water all round the map (tiles), so the camera can centre a castle that sits in a corner. Roads and coordinates are untouched. */
const WATER_PAD = 14;
/** The sea is drawn (and fogged) this many tiles beyond the map: far more than any window can show, even zoomed all the way out. */
const WATER_FAR = 90;
const PAN_SPEED = 900; // px per second at zoom 1 (keyboard)
// Things stand in front of each other by their y; parts of the map lie at negative y, so the ground
// layers sit far below anything that can stand on them.
/** Trees this close (tiles) to a battle turn see-through so the fighting stays visible. */
const BATTLE_CLEARING = 4;
const TREE_FADED_ALPHA = 0.3;
/** A siege is drawn this far (tiles) outside the gate in the wall (BattlePlayer's GATE_OUT): the battle cloud of one we do not replay stands there too. */
const SIEGE_OUT = 1.9;
/** Somebody else's column that reaches a castle's gate stands this far (tiles) outside the wall's line until its battle begins (see holdOutside): where its
 *  road turns off the road along the wall into the gate. */
const HOLD_OUT = 0.55;
/** Our soldiers go to the gate when an enemy column is this close (tiles) to it, and stand this far (tiles) behind the wall's line there. */
const MUSTER_RADIUS = 7, MUSTER_IN = 1.5;
const DEPTH_WATER = -100_000, DEPTH_GROUND = -90_000, DEPTH_ROAD = -80_000;

// Tilemap_color1: the flat grass island is the 3×3 block in the top-left of the sheet (9 tiles per row).
const GRASS = { tl: 0, t: 1, tr: 2, l: 9, c: 10, r: 11, bl: 18, b: 19, br: 20 };

/** Building signs stay above the bottom wall (which begins a little below this). */

/** Where the castle's health sign hangs: just inside the top edge of the world. */
const WALL_SIGN_Y = 66 * MAP_SCALE;

const LABEL_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontFamily: 'system-ui, sans-serif',
  fontSize: '15px',
  color: '#fff8e6',
  stroke: '#1d1b18',
  strokeThickness: 4,
  align: 'center',
};

interface BuildingSlot {
  level: number;
  sprites: Phaser.GameObjects.Sprite[];
  dust: Phaser.GameObjects.Sprite;
}


/** When the other colours' sheets (for watching after a fall) start loading in the background, after the map opened (ms). */
const SPECTATOR_WARM_MS = 20_000;

/**
 * The shared map with our own corner in full detail: everything here is cosmetic, driven by the
 * latest state from the server. Our region keeps the old castle scene's coordinates (see world.ts);
 * the other corners only show their castle, since that is all anyone knows about them.
 */
export class WorldScene extends Phaser.Scene {
  /** Set by main.ts: the player clicked something on the map (a window opens for it). */
  onSelect: (target: Target) => void = () => {};
  /** Set by main.ts: the player clicked empty ground. */
  onDeselect: () => void = () => {};
  /** Set by main.ts: once per frame, so the open window can follow its target. */
  onFrame: () => void = () => {};
  /** Set by main.ts: the minimap is drawn from the scene's own frame loop. */
  minimap: Minimap | null = null;
  private dragged = false;
  /** Screen px a second of the last drag (touch only), for the glide after a flick. */
  private dragVelocity = { x: 0, y: 0 };
  private lastMove: { x: number; y: number; t: number } | null = null;
  /** The middle of the view, remembered every frame (see the resize handler). */
  private viewCenter: { x: number; y: number } | null = null;
  private map: MapStateView | null = null;
  private keys: Record<string, Phaser.Input.Keyboard.Key> = {};

  private state: CastleView | null = null;
  private ready = false;
  private loadFailed = false;
  private buildings = new Map<BuildingType, BuildingSlot>();
  private workers!: Workers;
  private soldiers!: Soldiers;
  private lord!: Lord;
  private movers!: Movers;
  private fog!: Fog;
  private terrain!: Terrain;
  /** The roads, baked into textures once (see drawRoads). */
  private battles!: BattlePlayer;
  /** Called once the map is built (the screen is still under the clouds until then). */
  onReady?: () => void;
  private pendingBattles: BattleStartedView[] = [];
  /** Battles we can see but are not in: just a cloud of dust and crossed swords where they are. */
  private markers = new Map<string, Phaser.GameObjects.GameObject[]>();
  /** The signs over the map (HTML, set by the UI when it takes the scene). */
  labels!: WorldLabels;
  private trees: { sprite: Phaser.GameObjects.Sprite; tile: Vec }[] = [];
  /** The server's clock at the last castle state, and when that arrived (to run it on between ticks). */
  private clock = { elapsed: 0, at: performance.now(), speed: 1 };
  private otherCastles = new Map<number, { image: Phaser.GameObjects.Image; name: string; color: PlayerColor; fallen?: boolean }>();
  /** The latest scout report per rival (by seat), for the sign under their castle. */
  private reports = new Map<number, ScoutReportView>();
  private reportClock = 0;
  /** A fallen player sees every castle's inside, a fixed delay behind the game (see setSpectator). */
  private spectating = false;
  private pendingSpectator: SpectatorStateView | null = null;
  private regions = new Map<number, RegionDisplay>();
  private spectatorAssets: 'none' | 'loading' | 'ready' = 'none';
  /** The places of the forest we have found. */
  sites!: SiteLayer;
  private castleSprite!: Phaser.GameObjects.Image;
  /** Our own kingdom (its castle and buildings are drawn in its own style), and the rivals' that we may show: their castle in live sight, or a scout report. */
  private props: MapProps | null = null;
  private ownKingdom: string | null = null;
  private ownBanner: Phaser.GameObjects.Image | null = null;
  private ownCloth: Phaser.GameObjects.Image | null = null;
  private prevSoldiers: number | null = null;
  private lastPulse = 0;
  private lastTremor = 0;
  /** The walls round the regions, by seat. */
  private walls = new Map<number, WallRing>();
  /** Our own castle: has it fallen (null: not seen yet, so a castle already down is shown as a ruin without the show)? */
  private ownFallen: boolean | null = null;
  private lastPhase: string | null = null;
  private fx!: Effects;
  private chimneys!: Chimneys;
  private debug: DebugLayer | null = null;

  /** <paramref name="color"/>: the player's colour; units and buildings are drawn in it. */
  /** <paramref name="seed"/>: the room's (everybody in it draws the same decorations). */
  constructor(private readonly color: PlayerColor, private readonly layout: MapLayoutView, private readonly mySeat: number, private readonly seed = 1) {
    super('world');
    setWorldOrigin(this.ownRegion.origin);
  }

  private get ownRegion(): RegionView {
    return this.layout.regions.find((r) => r.seat === this.mySeat) ?? this.layout.regions[0];
  }

  preload(): void {
    this.load.on('loaderror', () => { this.loadFailed = true; });
    preloadAssets(this, this.color, [...this.otherColors, 'black']);
  }

  create(): void {
    if (this.loadFailed) {
      this.add.text(WORLD_WIDTH / 2, WORLD_HEIGHT / 2,
        t('Görseller bulunamadı.') + '\n' + t("Tiny Swords Free Pack'i client/public/assets/tiny-swords/ içine aç (README)."),
        { ...LABEL_STYLE, fontSize: '22px' }).setOrigin(0.5);
      return;
    }
    createAnimations(this, this.color, [...this.otherColors, 'black']);
    makeCampfire(this);
    const ground = this.drawGround();
    this.terrain = new Terrain(this, this.layout, this.seed, ground);
    setShadeHook((x, y, w, h) => this.terrain.shade(x, y, w, h));
    this.drawRoads();
    this.props = new MapProps(this, this.layout, this.seed);
    this.drawForest();
    this.drawOtherCastles();
    this.drawWalls();
    this.makeForestClickable();
    this.terrain.shade(CASTLE.x, CASTLE.y - 6, 470, 130);
    this.castleSprite = this.add.image(CASTLE.x, CASTLE.y, 'castle').setOrigin(0.5, 1).setScale(CASTLE.scale).setDepth(CASTLE.y);
    this.castleSprite.setInteractive({ useHandCursor: true }).on('pointerup', () => this.select({ kind: 'castle' }));
    for (const type of Object.keys(SITES) as BuildingType[]) this.createSite(type);
    this.workers = new Workers(this, this.labels);
    this.soldiers = new Soldiers(this, this.labels);
    this.lord = new Lord(this);
    this.movers = new Movers(this, this.color, this.labels);
    this.sites = new SiteLayer(this, this.labels, (id) => this.select({ kind: 'site', id }));
    this.movers.onSelect = (t) => this.select(t);
    this.movers.setRoads(this.layout.roads.map((r) => r.points));
    this.movers.setForests(this.layout.features.filter((f) => f.kind === 'forest').map((f) => ({ center: f.center, radius: f.radius })));
    this.movers.setWalls(this.layout.regions.map((r) => { // the outer edge of each castle's wall ring, where a column on the road beside it must keep off
      const o = toWorld(r.origin), east = r.corner === 'northWest' || r.corner === 'southWest', inset = 40;
      return { x: o.x + (east ? 4 : 4 + inset), y: o.y + 24, w: 16 * TILE - 8 - inset, h: 12 * TILE - 32 };
    }));
    // (a column held at a gate is hidden only by a siege it fights in: one that comes to join it is seen waiting until it joins)
    this.movers.inReplay = (at, color) => this.battles?.active.some((b) => { const c = this.battles.drawnAt(b); return Math.hypot(c.x - at.x, c.y - at.y) < 2.5 && (b.kind !== 'siege' || b.sides.some((x) => x.color === color)); }) ?? false;
    this.movers.hold = (color, at, heading) => this.holdOutside(color, at, heading);
    this.movers.blocked = (p, from) => this.blockedAt(p, from);
    // (our own gate, for the phantom army that reaches it and fades: Movers.dissolve)
    this.movers.atOwnGate = (tile) => {
      const g = this.layout.regions.find((r) => r.seat === this.mySeat)?.gate, w = this.walls.get(this.mySeat)?.gate();
      const held = w ? toTiles({ x: w.x - w.inward * HOLD_OUT * TILE, y: w.y }) : null; // (a column is held there, outside the wall: see holdOutside)
      return (!!g && Math.hypot(tile.x - g.x, tile.y - g.y) < 2.2) || (!!held && Math.hypot(tile.x - held.x, tile.y - held.y) < 3);
    };
    this.fog = new Fog(this, this.layout.size, WATER_FAR);
    this.fx = new Effects(this);
    this.movers.setEffects(this.fx);
    this.chimneys = new Chimneys(this);
    this.battles = new BattlePlayer(this, this.color, () => this.gameNow(), (seat) => this.courtyardOf(seat), this.fx);
    this.battles.claimColumn = (color, at) => this.movers.claimColumn(color, at);
    this.battles.gateAt = (at) => this.siegeGate(at);
    this.battles.onSiege = (seat, progress, wins, done) => this.siegeFx(seat, progress, wins, done);
    if (import.meta.env.DEV && !location.search.includes('nodebug')) {
      setTraceClock(() => this.gameNow().now);
      this.debug = new DebugLayer(this, this.movers, this.battles,
        () => [...this.workers.debugSprites(), ...this.soldiers.debugSprites(), this.lord.debugSprite(), ...this.sites.debugSprites(), ...[...this.regions.values()].flatMap((r) => r.debugSprites())],
        () => this.clock.speed, () => this.gameNow().now);
      this.debug.setRoads(this.layout.roads.map((r) => r.points));
      this.debug.setForests(this.layout.features.map((f) => ({ center: f.center, radius: f.radius })));
    }
    for (const b of this.pendingBattles) this.battles.start(b);
    this.pendingBattles = [];
    this.setupCamera();
    this.ready = true;
    this.time.delayedCall(SPECTATOR_WARM_MS, () => this.loadSpectatorSheets(true));
    this.warmFarView(() => this.onReady?.()); // the clouds part and the camera is already on our castle
    if (this.state) this.apply(this.state);
    if (this.map) this.setMap(this.map);
    if (this.pendingSpectator) this.setSpectator(this.pendingSpectator);
  }

  /** What we see on the map this tick. */
  setMap(state: MapStateView): void {
    if (this.spectating) return; // the spectator pictures decide what is drawn
    this.map = state;
    if (!this.ready) return;
    this.movers.sync(state);
    this.syncMarkers(state);
    this.sites.sync(state.sites, state.elapsedSeconds);
  }

  /**
   * Our own kingdom shows as a banner (its emblem on a shield) hung by our castle's gate, and nowhere else: rivals' castles are only in their player's
   * colour, so a kingdom is told by a scout report or the Oracle, never by how a castle looks.
   */
  setOwnKingdom(id: string | null): void {
    if (id === this.ownKingdom && this.ownBanner) return;
    this.ownKingdom = id;
    this.ownBanner?.destroy(); this.ownCloth?.destroy();
    this.ownBanner = null; this.ownCloth = null;
    const keys = id ? kingdomBanner(this, id) : null;
    if (!keys) return;
    const x = CASTLE.x - 92, base = CASTLE.y - 8, scale = 1.35, poleH = 120 * scale;
    this.ownBanner = this.add.image(x, base, keys.pole).setOrigin(0.5, 1).setScale(scale).setDepth(CASTLE.y + 1);
    // the cloth hangs from the crossbar and sways a little in the wind (still when effects are reduced)
    this.ownCloth = this.add.image(x, base - poleH + 18 * scale, keys.cloth).setOrigin(0.5, 0).setScale(scale).setDepth(CASTLE.y + 2);
    if (!reducedEffects()) this.tweens.add({ targets: this.ownCloth, angle: { from: -2.2, to: 2.2 }, scaleX: { from: scale, to: scale * 0.94 }, duration: 1700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }

  private syncMarkers(state: MapStateView): void {
    // A battle we fight in is shown by its replay (and not by the cloud, before it starts or after it ends).
    const shown = new Set(state.battles.filter((b) => !this.battles.hasPlayed(b.id)).map((b) => b.id));
    for (const [id, parts] of this.markers) {
      if (shown.has(id)) continue;
      parts.forEach((p) => p.destroy());
      this.labels.remove(`battle:${id}`);
      this.markers.delete(id);
    }
    for (const b of state.battles) {
      if (!shown.has(b.id) || this.markers.has(b.id)) continue;
      const p = toWorld(this.battleSpot(b.at));
      const dust = this.add.sprite(p.x, p.y, 'dust').setScale(3).setDepth(p.y).setAlpha(0.9);
      dust.play('dust');
      this.labels.set(`battle:${b.id}`, { x: p.x, y: p.y - 46, html: sign(`<i class="ico ico-sword"></i><b>${t('Savaş')}</b>`, 'wl-fight') });
      this.markers.set(b.id, [dust]);
    }
  }

  /** The battles being replayed right now (the choice of whom to hit at a gate reads them). */
  battleViews(): BattleStartedView[] {
    return this.battles?.active ?? [];
  }

  /** A battle we fight in: replayed on the map from its record. */
  playBattle(battle: BattleStartedView): void {
    trace('battle-received', battle.id, `${battle.kind} started at ${battle.startedAt.toFixed(1)}, now ${this.gameNow().now.toFixed(1)}`);
    if (this.ready) this.battles.start(battle);
    else this.pendingBattles.push(battle);
  }

  private auditIn = 1;
  private auditReported = new Set<string>();
  private musterIn = 0;

  /**
   * An enemy army at our gate (held outside it, or near it on the road), or our gate besieged: our soldiers leave the fire and line up behind the gate
   * (the replay's defenders then come out from there); when it is gone, they go back to the fire. Four times a second; only what we see.
   */
  private musterAtGate(dt: number): void {
    this.musterIn -= dt;
    if (this.musterIn > 0 || this.spectating) return;
    this.musterIn = 0.25;
    const w = this.walls.get(this.mySeat), fell = this.ownFallen === true;
    if (!w || fell) { this.soldiers.muster(null); return; }
    const g = w.gate();
    const outside = toTiles({ x: g.x - g.inward * HOLD_OUT * TILE, y: g.y });
    const threat = this.movers.armyNear(outside, MUSTER_RADIUS, this.color) || this.battles.active.some((b) => b.kind === 'siege' && b.sides[1]?.seat === this.mySeat);
    this.soldiers.muster(threat ? { x: g.x + g.inward * MUSTER_IN * TILE, y: g.y, inward: g.inward } : null);
  }

  /** Once a second: one army, one drawing. A doubled or stray column is reported once (and shows in the dev console). */
  private auditMovers(dt: number): void {
    this.auditIn -= dt;
    if (this.auditIn > 0) return;
    this.auditIn = 1;
    for (const p of this.movers.audit()) {
      if (this.auditReported.has(p)) continue;
      this.auditReported.add(p);
      reportError('mover-audit', new Error(p), { source: 'movers' });
    }
  }

  /** The server's game time right now, run on from the last castle state at the game speed. */
  private gameNow(): { now: number; speed: number } {
    const { elapsed, at, speed } = this.clock;
    return { now: elapsed + Math.min(((performance.now() - at) / 1000) * speed, 1.5 * speed), speed };
  }

  /** Where a player's soldiers come down from to a siege (scene pixels): ours from round the camp fire, or from behind the gate when they have gone there to meet an enemy. */
  private courtyardOf(seat: number): { x: number; y: number } | null {
    const region = this.layout.regions.find((r) => r.seat === seat);
    if (!region) return null;
    if (seat === this.mySeat && this.soldiers.mustered) return this.soldiers.mustered;
    // (somebody else's soldiers at home are not shown: theirs come out from just behind their gate)
    const w = seat === this.mySeat ? null : this.walls.get(seat)?.gate();
    if (w) return { x: w.x + w.inward * MUSTER_IN * TILE, y: w.y };
    const o = toWorld(region.origin);
    return { x: o.x + CAMP.x, y: o.y + CAMP.y };
  }

  /**
   * The gate in the wall of the castle whose door is at `at` (tiles): a siege there is drawn at it (the server's battle is at the door, in the yard;
   * the rule and the timing stay the server's). Null when `at` is no castle's door.
   */
  siegeGate(at: Vec): { x: number; y: number; inward: number; half: number } | null {
    for (const r of this.layout.regions) {
      if (r.seat === null || Math.hypot(r.gate.x - at.x, r.gate.y - at.y) > 0.5) continue;
      return this.walls.get(r.seat)?.gate() ?? null;
    }
    return null;
  }

  /** Where a battle at `at` (tiles) is shown: a siege in front of the gate in the wall, any other where it is. */
  private battleSpot(at: Vec): Vec {
    const w = this.siegeGate(at);
    return w ? toTiles({ x: w.x - w.inward * SIEGE_OUT * TILE, y: w.y }) : at;
  }

  /**
   * Somebody else's army column does not walk into a castle's yard (cosmetic: the server walks it to the castle's door, where the battle is): while
   * the castle stands, a column on the last stretch of road to its gate, or inside the wall, is held outside the gate (it stands there until the
   * battle begins, and a column leaving the door after one appears there). A castle that fell is open. Null: not held.
   */
  private holdOutside(color: PlayerColor, at: Vec, heading: Vec): { at: Vec; out: Vec } | null {
    const p = toWorld(at);
    for (const r of this.layout.regions) {
      if (r.seat === null || r.color === color) continue;
      const wall = this.walls.get(r.seat);
      if (!wall || wall.isFallen) continue;
      const g = wall.gate(), box = wall.inside();
      const s = ((p.x - g.x) * g.inward) / TILE; // tiles inside the wall's line (negative: outside it)
      const inYard = s > 0 && p.x > box.left && p.x < box.right && p.y > box.top && p.y < box.bottom;
      const approach = s > -HOLD_OUT && s <= 0 && Math.abs(p.y - g.y) < 0.6 * TILE && Math.abs(heading.x) > 0.7;
      if (inYard || approach) return { at: toTiles({ x: g.x - g.inward * HOLD_OUT * TILE, y: g.y }), out: { x: -g.inward, y: 0 } };
    }
    return null;
  }

  /** Development (battle-check): the gate and yard of every castle's wall (scene px), and whether it fell. */
  debugWalls(): { seat: number; color: PlayerColor | null; gate: { x: number; y: number; inward: number; half: number }; inside: { left: number; right: number; top: number; bottom: number }; fallen: boolean }[] {
    return this.layout.regions.filter((r) => r.seat !== null && this.walls.has(r.seat)).map((r) => {
      const w = this.walls.get(r.seat!)!;
      return { seat: r.seat!, color: r.color, gate: w.gate(), inside: w.inside(), fallen: w.isFallen };
    });
  }

  /** Players who fell: their castle greys out. */
  setRoom(room: RoomView): void {
    for (const p of room.players) {
      const c = this.otherCastles.get(p.seat);
      if (!c) continue;
      this.markFallen(p.seat, c, p.eliminated);
      this.setEnemySign(p.seat, c, p.eliminated);
    }
  }

  /**
   * While a siege is replayed its castle smokes, and burns when the attacker is winning (a lost siege only smokes, and the smoke clears a few seconds
   * after). A castle that falls goes on smouldering. Cosmetic: it only follows the replay the players in that battle already watch.
   */
  private siegeFx(seat: number, progress: number, wins: boolean, done: boolean): void {
    const lord = seat === this.mySeat ? this.lord : this.regions.get(seat)?.lord;
    lord?.fight(!done, () => { const at = lord.where(); return this.battles.nearestBesieger(seat, at.x, at.y); }); // the lord swings his mace at his own gate while it is besieged
    const img = seat === this.mySeat ? this.castleSprite : this.otherCastles.get(seat)?.image;
    if (!img) return;
    const id = `siege:${seat}`;
    if (done) {
      // A lost siege clears a few seconds after; a won one too unless the castle really fell (a raid of horsemen wins the gate and the castle stands).
      const clearAfter = wins ? 6000 : 4000;
      this.time.delayedCall(clearAfter, () => {
        const fell = seat === this.mySeat ? this.ownFallen === true : this.otherCastles.get(seat)?.fallen === true;
        if (!fell) this.fx.clearDamage(id);
      });
      return;
    }
    this.fx.damage(id, img.x, img.y, 1 - progress * (wins ? 0.8 : 0.5), false);
    if (seat === this.mySeat && performance.now() - this.lastTremor > 1100) { this.lastTremor = performance.now(); this.fx.shake(160, 0.0028); } // the walls take a beating
  }

  /** Another player's castle falls (everybody sees it: it is public): fireballs and a collapse; one already down when we first look is just a ruin. */
  private markFallen(seat: number, c: { image: Phaser.GameObjects.Image; fallen?: boolean }, fallen: boolean): void {
    const was = c.fallen;
    c.fallen = fallen;
    c.image.setAlpha(1); // (a fallen castle is a solid ruin, see Effects.ruin; never see-through)
    if (fallen) this.walls.get(seat)?.ruin(this.fx);
    const rest = c.image.getData('rest') ?? CASTLE.scale;
    if (fallen && was === false) { this.fx.hitStop(70); this.fx.slowMo(); this.fx.collapse(c.image, c.image.x, c.image.y, rest, false); this.time.delayedCall(1300, () => this.fx.damage(`siege:${seat}`, c.image.x, c.image.y, 0, true)); }
    else if (fallen && was === undefined) { this.fx.ruin(c.image, rest); this.fx.damage(`siege:${seat}`, c.image.x, c.image.y, 0, true); }
  }

  /** The sign under another player's castle: their name, and the last scout report we have of it. */
  private setEnemySign(seat: number, c: { name: string; color: PlayerColor }, fallen: boolean): void {
    const region = this.layout.regions.find((r) => r.seat === seat)!;
    const base = toWorld(region.origin);
    const name = sign(`<i class="dot" style="background:${COLOR_CSS[c.color] ?? '#888'}"></i><b>${esc(tr(c.name))}</b>${fallen ? ` <small>${t('(düştü)')}</small>` : ''}`);
    // The last scout report stays under the castle: what we know of it, and how old that is. (A spectator sees all, so no report.)
    const report = this.spectating ? undefined : this.reports.get(seat);
    this.labels.set(`castle:${seat}`, {
      x: base.x + CASTLE.x, y: base.y + CASTLE.y + 16, anchor: 'top',
      html: `<div class="wl-stack">${name}${report ? scoutSignHtml(report, this.reportClock) : ''}</div>`,
    });
  }

  // ---- spectating ----------------------------------------------------------------------------

  /**
   * A picture of the whole world for a player whose castle has fallen (the server sends them a fixed time late):
   * no fog, every castle's inside, every army and scout. Our own castle goes on being drawn by the normal code,
   * fed from the picture instead of the live state.
   */
  /** Trees by 128 px cell (their trunks, scene px), built on first use. */
  private treeCells: Map<string, { x: number; y: number }[]> | null = null;
  private feetCache: { at: number; list: { l: number; t: number; r: number; b: number }[] } | null = null;
  /**
   * May a marching soldier stand at `p` (scene px), coming from `from` (its column's line on the road)? Not on a wall or a tower (nor through one), not
   * in a tree's trunk, not in a building's feet. Cosmetic only (the server walks the army along its road whatever is drawn).
   */
  blockedAt(p: { x: number; y: number }, from: { x: number; y: number }): boolean {
    for (const w of this.walls.values()) if (w.blocks(p, from)) return true;
    if (!this.treeCells) {
      this.treeCells = new Map();
      for (const t of this.trees) {
        const k = `${Math.floor(t.sprite.x / 128)},${Math.floor(t.sprite.y / 128)}`;
        (this.treeCells.get(k) ?? this.treeCells.set(k, []).get(k)!).push({ x: t.sprite.x, y: t.sprite.y - 6 });
      }
    }
    const cx = Math.floor(p.x / 128), cy = Math.floor(p.y / 128);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++)
      for (const t of this.treeCells.get(`${cx + dx},${cy + dy}`) ?? []) if (Math.abs(p.x - t.x) < 22 && Math.abs(p.y - t.y) < 16) return true;
    // the buildings' feet (gathered again every half second: buildings grow and change)
    if (!this.feetCache || this.time.now - this.feetCache.at > 500) this.feetCache = { at: this.time.now, list: [...(this.workers?.feet() ?? []), ...[...this.regions.values()].flatMap((r) => r.feet())] };
    return this.feetCache.list.some((r) => p.x > r.l - 6 && p.x < r.r + 6 && p.y > r.t - 6 && p.y < r.b + 6);
  }

  /** The director: the box the soldiers of a battle being replayed stand in (world px), or null. */
  battleBounds(id: string, reach: number): { x: number; y: number; w: number; h: number } | null { return this.battles?.bounds(id, reach) ?? null; }

  /** The room's speed now (×1 normally; the director's camera moves with it). */
  get speedNow(): number { return this.state?.speed ?? 1; }

  /**
   * The other colours' sheets a spectator needs. <paramref name="background"/>: fetched early in the match, one file at a time, so a player who falls does not
   * wait for them (and each file's upload lands in a frame of its own instead of a ~100 ms frame when they fell); a fall during that load speeds it up.
   */
  private loadSpectatorSheets(background: boolean): void {
    if (this.spectatorAssets === 'loading') { if (!background) this.load.maxParallelDownloads = 6; return; }
    if (this.spectatorAssets !== 'none' || !this.sys?.isActive()) return;
    this.spectatorAssets = 'loading';
    const parallel = this.load.maxParallelDownloads;
    if (background) this.load.maxParallelDownloads = 1;
    loadSpectatorAssets(this, this.otherColors, () => {
      this.load.maxParallelDownloads = parallel;
      this.spectatorAssets = 'ready';
      if (this.pendingSpectator) this.setSpectator(this.pendingSpectator);
    });
  }

  setSpectator(frame: SpectatorStateView): void {
    if (!this.ready) { this.pendingSpectator = frame; return; }
    // The other colours sheets are loaded the first time (a moment); the newest picture waits for them.
    if (this.spectatorAssets !== 'ready') {
      this.pendingSpectator = frame;
      this.loadSpectatorSheets(false);
      return;
    }
    this.pendingSpectator = null;
    if (!this.spectating) this.enterSpectator();
    for (const c of frame.castles) {
      if (c.seat === this.mySeat) this.applyOwnPicture(c, frame.elapsedSeconds);
      else this.applyOtherPicture(c);
    }
    // Armies, scouts and battles come as what others see of each other, but all of them; the clock is the picture's.
    const map: MapStateView = { elapsedSeconds: frame.elapsedSeconds, vision: [], own: [], seen: frame.movers, battles: frame.battles, trail: [], sites: frame.sites };
    this.map = map;
    this.movers.sync(map);
    this.syncMarkers(map);
    this.sites.sync(frame.sites, frame.elapsedSeconds);
    this.clock = { elapsed: frame.elapsedSeconds, at: performance.now(), speed: this.state?.speed ?? 1 };
  }

  private enterSpectator(): void {
    this.spectating = true;
    trace('spectator-enter', `seat:${this.mySeat}`);
    this.fog.setVisible(false);
    if (this.minimap) this.minimap.fogless = true;
    for (const r of this.layout.regions) {
      if (r.seat === null || r.seat === this.mySeat) continue;
      if (r.color) this.regions.set(r.seat, new RegionDisplay(this, this.labels, r.seat, toWorld(r.origin), r.color, this.color));
    }
  }

  private applyOwnPicture(c: SpectatorCastleView, elapsed: number): void {
    if (!this.state) return;
    this.apply({
      ...this.state, buildings: c.buildings, jobs: c.jobs, units: c.units, elapsedSeconds: elapsed, eliminated: c.eliminated,
    });
  }

  private applyOtherPicture(c: SpectatorCastleView): void {
    this.regions.get(c.seat)?.sync(c);
    const castle = this.otherCastles.get(c.seat);
    if (!castle) return;
    this.markFallen(c.seat, castle, c.eliminated);
    this.setEnemySign(c.seat, castle, c.eliminated);
  }

  /** Point the camera at a spot on the map (minimap clicks). */
  lookAt(tile: Vec): void {
    const p = toWorld(tile);
    this.cameras.main.centerOn(p.x, p.y);
  }

  /** Other players' corners (tiles): what the trail of our scouts does not open. */
  private get foreignRegions(): Rect[] {
    return this.layout.regions.filter((r) => r.seat !== null && r.seat !== this.mySeat)
      .map((r) => ({ x: r.origin.x, y: r.origin.y, w: r.width, h: r.height }));
  }

  private get otherColors(): PlayerColor[] {
    return this.layout.regions.map((r) => r.color).filter((c): c is PlayerColor => !!c && c !== this.color);
  }

  /** A click on a thing on the map (not the end of a drag). */
  private select(target: Target): void {
    if (!this.dragged && !this.spectating) this.onSelect(target);
  }

  /** Look at the castle a window is about (an enemy's is far away; ours is where the camera starts). */
  focus(target: Target): void {
    if (target.kind === 'castle') { this.centerOnCastle(); return; }
    if (target.kind !== 'enemy') return;
    const region = this.layout.regions.find((r) => r.seat === target.seat);
    if (!region) return;
    const cam = this.cameras.main;
    cam.setZoom(Phaser.Math.Clamp(Math.min(cam.width / (1100 * MAP_SCALE * this.farView()), cam.height / (830 * MAP_SCALE * this.farView())), this.minZoom(), MAX_ZOOM));
    this.lookAt({ x: region.origin.x + CASTLE.x / TILE, y: region.origin.y + (CASTLE.y - 120) / TILE });
  }

  /** The middle of the map: the forest with the big camp, far enough out to see most of it. */
  focusForest(): void {
    const cam = this.cameras.main, size = this.layout.size;
    cam.setZoom(Phaser.Math.Clamp(Math.min(cam.width, cam.height) / (size * TILE * 0.45), this.minZoom(), MAX_ZOOM));
    this.lookAt({ x: size / 2, y: size / 2 });
  }

  /** Where a point of the scene (px) is on the screen (CSS px). The canvas fills the window. */
  screenOf(p: { x: number; y: number }): { x: number; y: number } {
    const cam = this.cameras.main, v = cam.worldView;
    return { x: (p.x - v.x) * cam.zoom, y: (p.y - v.y) * cam.zoom };
  }

  /** The screen position (and rough half-width) of what a window is about; null if it has no place. */
  anchorOf(target: Target): Anchor | null {
    if (!this.cameras?.main) return null; // the scene is shut down (a fallen player's picture is being rebuilt)
    const zoom = this.cameras.main.zoom;
    const at = (x: number, y: number, reach: number): Anchor => ({ ...this.screenOf({ x, y }), reach: reach * zoom });
    switch (target.kind) {
      case 'building': {
        const site = SITES[target.type];
        return at(site.center.x, site.center.y, site.area.w / 2);
      }
      case 'castle': return at(CASTLE.x, CASTLE.y - 150, 190);
      case 'enemy': {
        const region = this.layout.regions.find((r) => r.seat === target.seat);
        if (!region) return null;
        const base = toWorld(region.origin);
        return at(base.x + CASTLE.x, base.y + CASTLE.y - 150, 190);
      }
      case 'forest': {
        // The middle of the quarter that was clicked.
        const forest = this.layout.features.find((f) => f.kind === 'forest');
        if (!forest) return null;
        const p = toWorld(forest.center), r = forest.radius * TILE * 0.5;
        const dx = target.id.endsWith('West') ? -1 : 1, dy = target.id.startsWith('north') ? -1 : 1;
        return at(p.x + dx * r, p.y + dy * r, 150);
      }
      case 'site': {
        const p = this.sites.positionOf(target.id);
        return p ? at(p.x, p.y - 30, 70) : null;
      }
      default: {
        // One of our armies or scouts on the road.
        const p = this.movers.worldPosition(target);
        return p ? at(p.x, p.y - 20, 50) : null;
      }
    }
  }

  /** Our army that a click on the map meant: the n-th army of the map state is the n-th of the castle state. */
  resolveArmy(publicId: string): ArmyView | undefined {
    const own = this.map?.own.filter((o) => o.kind === 'army') ?? [];
    const i = own.findIndex((o) => o.id === publicId);
    if (i < 0) return undefined;
    const army = this.state?.war.armies[i];
    return army && army.targetSeat === own[i].targetSeat && (army.state === 'returning') === own[i].returning ? army : undefined;
  }

  /**
   * The forest answers a click, below everything else that can be clicked: which quarter was clicked (by the corner
   * it belongs to) tells the window which tour to offer. The clickable area is the square the ring road makes.
   */
  private makeForestClickable(): void {
    for (const f of this.layout.features.filter((x) => x.kind === 'forest')) {
      const p = toWorld(f.center), half = (f.radius + 2) * TILE;
      const zone = this.add.zone(p.x, p.y, half * 2, half * 2).setDepth(-50_000).setInteractive({ useHandCursor: true });
      zone.on('pointerup', (pointer: Phaser.Input.Pointer) => {
        const corner = `${pointer.worldY < p.y ? 'north' : 'south'}${pointer.worldX < p.x ? 'West' : 'East'}`;
        this.select({ kind: 'forest', id: corner });
      });
    }
  }

  /** Back to our own castle (button and space bar). */
  centerOnCastle(): void {
    const cam = this.cameras.main;
    // The whole castle (a region and a little margin) fits on screen.
    cam.setZoom(Phaser.Math.Clamp(Math.min(cam.width / (1100 * MAP_SCALE * this.farView()), cam.height / (830 * MAP_SCALE * this.farView())), this.minZoom(), MAX_ZOOM));
    cam.centerOn(CASTLE.x, CASTLE.y - 120);
  }

  /** On a phone the first view is farther out: the castle and what is around it are seen together. */
  private farView(): number { return isTouch() ? 1.35 : 1; }

  /** The map always fills the view: never zoom out further than this. */
  private minZoom(): number {
    const cam = this.cameras.main, size = this.layout.size * TILE;
    return Math.max(cam.width / size, cam.height / size);
  }

  setState(state: CastleView): void {
    if (this.ready && this.lastPhase === 'preparation' && state.phase === 'war') this.cameras.main.flash(380, 255, 232, 180); // the war begins
    this.lastPhase = state.phase;
    this.state = state;
    if (this.ready && !this.spectating) {
      this.reports = new Map(state.scouting.reports.map((r) => [r.targetSeat, r]));
      this.reportClock = state.elapsedSeconds;
      for (const [seat, c] of this.otherCastles) this.setEnemySign(seat, c, !!c.fallen);
    }
    if (this.ready && !this.spectating) this.apply(state); // a spectator's castle is drawn from the delayed pictures
  }

  update(_time: number, delta: number): void {
    if (!this.ready) return;
    const dt = Math.min(delta, 100) / 1000;
    // The canvas is the whole window: follow it (Phaser does not always notice a window that shrinks).
    if (this.scale.gameSize.width !== window.innerWidth || this.scale.gameSize.height !== window.innerHeight)
      this.scale.resize(window.innerWidth, window.innerHeight);
    this.viewCenter = { x: this.cameras.main.midPoint.x, y: this.cameras.main.midPoint.y };
    // Each part on its own: a failure in one must not end the frame loop (the whole picture would freeze).
    guarded('scene-update', () => this.terrain.update(dt, this.cameras.main.worldView), 'terrain');
    guarded('scene-update', () => this.props?.cull(this.cameras.main.worldView), 'props');
    guarded('scene-update', () => this.chimneys.update(), 'chimneys');
    guarded('scene-update', () => sfx.setAmbient('gallop', this.movers.gallopLevel()), 'gallop');
    guarded('scene-update', () => sfx.setFire(document.documentElement.classList.contains('in-menu') ? 0 : hearing(this, CAMP.x, CAMP.y) ** 1.5), 'fire-sound'); // the camp fire crackles louder the nearer the camera is
    guarded('scene-update', () => this.workers.update(dt), 'workers');
    guarded('scene-update', () => { for (const r of this.regions.values()) r.update(dt); }, 'regions');
    guarded('scene-update', () => this.movers.update(dt), 'movers');
    guarded('scene-update', () => this.auditMovers(dt), 'audit');
    guarded('scene-update', () => this.musterAtGate(dt), 'muster');
    if (this.debug) guarded('scene-update', () => this.debug!.update(dt), 'debug');
    guarded('scene-update', () => this.battles.update(), 'battles');
    guarded('scene-update', () => this.onFrame(), 'onFrame');
    guarded('scene-update', () => this.clearTreesAroundBattles(dt), 'trees');
    guarded('scene-update', () => this.panWithKeys(dt), 'keys');
    guarded('scene-update', () => this.glide(dt), 'glide');
    if (this.map) {
      const map = this.map;
      // The castle's circle comes from the server; the walking circles follow the drawn armies and scouts.
      const fixed = map.vision.slice(0, 1);
      const moving = this.movers.ownVision();
      guarded('scene-update', () => { if (!this.spectating) this.fog.draw(fixed, moving, [...map.trail, ...(map.explored ?? [])], this.foreignRegions); }, 'fog');
      guarded('scene-update', () => {
        const view = this.cameras.main.worldView;
        const tl = toTiles({ x: view.x, y: view.y });
        const battles = [...map.battles.map((b) => b.at), ...this.battles.active.map((b) => b.at)];
        this.minimap?.draw([...fixed, ...moving], this.movers.all(), { x: tl.x, y: tl.y, w: view.width / TILE, h: view.height / TILE }, battles, [...map.trail, ...(map.explored ?? [])], this.foreignRegions,
          map.sites.map((s) => ({ position: s.position, kind: s.kind, gone: s.gone })));
      }, 'minimap');
    }
  }

  /** Our castle fell: the banner by its gate sinks, tilted, and greys out. */
  private lowerBanner(): void {
    const b = this.ownBanner, cloth = this.ownCloth;
    if (!b) return;
    if (cloth) { this.tweens.killTweensOf(cloth); this.tweens.add({ targets: cloth, y: cloth.y + 26, angle: 24, alpha: 0.55, duration: 900, ease: 'Bounce.easeOut' }); cloth.setTint(0x909090); }
    this.tweens.add({ targets: b, y: b.y + 26, angle: 24, alpha: 0.55, duration: 900, ease: 'Bounce.easeOut' });
    b.setTint(0x909090);
  }

  private apply(s: CastleView): void {
    // A worker becomes a soldier: sparks over the camp. An army is on its way to us: a red ring swells from the gate, again and again.
    const soldiers = s.units.reduce((n, u) => n + u.soldiers, 0);
    if (this.prevSoldiers !== null && soldiers > this.prevSoldiers) this.fx.sparkle(CAMP.x, CAMP.y - 12);
    this.prevSoldiers = soldiers;
    if (!s.eliminated && s.war.incoming.length > 0 && this.time.now - this.lastPulse > 1500) { this.lastPulse = this.time.now; this.fx.pulse(GATE.x, GATE.y, 0xe0392b, 150); }
    for (const b of s.buildings) this.updateBuilding(b, s);
    this.workers.sync(s.jobs);
    this.soldiers.sync(s.units);
    this.movers.setGameSpeed(s.speed);
    this.setOwnKingdom(s.kingdom?.id ?? null);
    this.clock = { elapsed: s.elapsedSeconds, at: performance.now(), speed: s.speed };
    this.updateWall(s);
  }

  /** The sign above our castle; a fallen castle collapses (or, when we first look, is just a ruin). */
  private updateWall(s: CastleView): void {
    this.labels.set('castle:own', {
      x: CASTLE.x, y: WALL_SIGN_Y, anchor: 'top',
      html: `<div class="wl-stack">${sign(`<i class="ico ico-shield"></i><b>${t('Kale')}</b>${s.eliminated ? ` <small>${t('(düştü)')}</small>` : ''}`)}</div>`,
    });
    if (s.eliminated) this.walls.get(this.mySeat)?.ruin(this.fx);
    const rest = this.castleSprite.getData('rest') ?? CASTLE.scale;
    if (s.eliminated && this.ownFallen === false) { pulse('#8a1a12', 0.4, 500, 2400); this.fx.hitStop(70); this.fx.slowMo(); this.lowerBanner(); this.fx.collapse(this.castleSprite, CASTLE.x, CASTLE.y, rest, true); this.time.delayedCall(1300, () => this.fx.damage(`siege:${this.mySeat}`, CASTLE.x, CASTLE.y, 0, true)); }
    else if (s.eliminated && this.ownFallen === null) { this.fx.ruin(this.castleSprite, rest); this.fx.damage(`siege:${this.mySeat}`, CASTLE.x, CASTLE.y, 0, true); }
    if (s.eliminated) this.lord.setFallen(true, this.ownFallen === false);
    this.ownFallen = s.eliminated;
    this.castleSprite.setAlpha(1); // (a fallen castle is a solid ruin in every view; never see-through)
  }

  // ---- ground ------------------------------------------------------------------------------

  /** The colour of the pack's water tile (read once from its first pixel; the sea behind the map is that one colour). */
  private waterColor(): number {
    const px = this.textures.getPixel(0, 0, 'water');
    return px ? Phaser.Display.Color.GetColor(px.red, px.green, px.blue) : 0x47aba9;
  }

  /** The whole map: one grass island inside a one-tile water border. */
  private drawGround(): Phaser.Tilemaps.TilemapLayer {
    const topLeft = toWorld({ x: 0, y: 0 });
    const cols = this.layout.size, rows = this.layout.size;
    // The open sea is one flat colour (the pack's water tile is a plain fill). It used to be a tile sprite as big as the sea, and Phaser backs a tile sprite
    // with a texture of its own size: 15104 x 15104 px, 870 MB of GPU memory, which is what killed iOS Safari. A plain rectangle costs nothing.
    this.add.rectangle(topLeft.x - WATER_FAR * TILE, topLeft.y - WATER_FAR * TILE, (cols + 2 * WATER_FAR) * TILE, (rows + 2 * WATER_FAR) * TILE, this.waterColor())
      .setOrigin(0).setDepth(DEPTH_WATER);
    // grass-green under the island (inside its coast): whatever hairline might open between ground tiles shows grass, never the sea
    this.add.rectangle(topLeft.x + 2 * TILE, topLeft.y + 2 * TILE, (cols - 4) * TILE, (rows - 4) * TILE, 0x79a03a).setOrigin(0).setDepth(DEPTH_GROUND - 0.5);
    const data = Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x) => {
      if (x === 0 || y === 0 || x === cols - 1 || y === rows - 1) return -1;
      const top = y === 1, bottom = y === rows - 2, left = x === 1, right = x === cols - 2;
      if (top) return left ? GRASS.tl : right ? GRASS.tr : GRASS.t;
      if (bottom) return left ? GRASS.bl : right ? GRASS.br : GRASS.b;
      return left ? GRASS.l : right ? GRASS.r : GRASS.c;
    }));
    const map = this.make.tilemap({ data, tileWidth: TILE_ART, tileHeight: TILE_ART });
    const tiles = map.addTilesetImage('tiles', 'tiles', TILE_ART, TILE_ART, 0, 0)!;
    return map.createLayer(0, tiles, topLeft.x, topLeft.y)!.setScale(MAP_SCALE).setDepth(DEPTH_GROUND); // the map's tile is MAP_SCALE times the art's
  }

  /**
   * Dirt roads between the gates, round the forest and through it. They never change, so they are drawn ONCE (a Graphics object that is not on
   * the display list) and baked into square textures, only those squares the roads touch: a frame then costs a few textured quads instead of
   * re-running hundreds of path commands.
   */
  private drawRoads(): void {
    const forest = this.layout.features.find((f) => f.kind === 'forest');
    const centre = forest ? toWorld(forest.center) : null;
    bakeRoads(this, this.layout.roads, this.layout.size, forest && centre ? { center: centre, radius: forest.radius * TILE } : null, DEPTH_ROAD);
    placeSignposts(this, this.layout.roads, this.seed);
    this.terrain.roadEdges(this.layout.roads, 37);
  }

  /** Trees fill the forest, leaving the roads through it clear. Seeded, so everyone sees the same forest. */
  private drawForest(): void {
    const rnd = seeded(7);
    for (const forest of this.layout.features.filter((f) => f.kind === 'forest')) {
      const count = Math.round(forest.radius * forest.radius * 1.7);
      this.undergrowth(forest.center, forest.radius, rnd);
      for (let i = 0, placed = 0; i < count * 4 && placed < count; i++) {
        const angle = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * forest.radius;
        const p = { x: forest.center.x + Math.cos(angle) * r, y: forest.center.y + Math.sin(angle) * r };
        const clearOfRoads = this.layout.roads.every((road) =>
          road.points.slice(1).every((b, j) => distanceToSegment(p, road.points[j], b) > 1.1));
        if (!clearOfRoads) continue;
        placed++;
        const w = toWorld(p);
        const key = rnd() < 0.5 ? 'tree1' : 'tree2';
        const scale = 0.75 + rnd() * 0.25;
        const sprite = this.add.sprite(w.x, w.y, key).setOrigin(0.5, 0.9).setScale(scale).setDepth(w.y);
        playFrom(sprite, key, Math.floor(rnd() * 4));
        // deeper into the forest the trees are darker (a multiply tint), and every tree stands in a soft shadow
        const deep = Math.max(0, 1 - r / forest.radius);
        sprite.setTint(Phaser.Display.Color.GetColor(255 - deep * 70, 255 - deep * 42, 255 - deep * 62));
        this.terrain.treeShadow(w.x, w.y, scale);
        this.trees.push({ sprite, tile: p });
      }
    }
  }

  /** Bushes between the trees (and clear of the roads through the forest). */
  private undergrowth(center: Vec, radius: number, rnd: () => number): void {
    for (let i = 0, placed = 0; i < 400 && placed < 34; i++) {
      const angle = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * radius * 0.92;
      const p = { x: center.x + Math.cos(angle) * r, y: center.y + Math.sin(angle) * r };
      if (!this.layout.roads.every((road) => road.points.slice(1).every((b, j) => distanceToSegment(p, road.points[j], b) > 1.3))) continue;
      placed++;
      const w = toWorld(p), key = rnd() < 0.5 ? 'bush3' : 'bush4';
      const bush = this.add.sprite(w.x, w.y, key).setOrigin(0.5, 0.75).setScale(0.55 + rnd() * 0.25).setTint(0xa8c4a8).setDepth(w.y);
      playFrom(bush, key, Math.floor(rnd() * 4));
    }
  }

  /** Trees near any battle we can see fade out, and come back when it is over. */
  private clearTreesAroundBattles(dt: number): void {
    const spots = [...(this.map?.battles.map((b) => this.battleSpot(b.at)) ?? []), ...this.battles.active.map((b) => this.battles.drawnAt(b))];
    const k = Math.min(1, dt * 8);
    // The ground round a place we have found is cleared of trees (and trees near a battle turn see-through).
    const sites = this.sites?.tiles() ?? [];
    for (const t of this.trees) {
      const near = spots.some((s) => Math.hypot(t.tile.x - s.x, t.tile.y - s.y) < BATTLE_CLEARING);
      const cleared = sites.some((s) => Math.hypot(t.tile.x - s.position.x, t.tile.y - s.position.y) < (s.kind === 'bigCamp' ? 3.4 : s.kind === 'chest' ? 1.2 : 2.1));
      const goal = cleared ? 0 : near ? TREE_FADED_ALPHA : 1;
      if (Math.abs(t.sprite.alpha - goal) > 0.01) t.sprite.setAlpha(t.sprite.alpha + (goal - t.sprite.alpha) * k);
    }
  }

  /** The other players' castles in their colour: where they are is public, what is inside is not. */
  /** A wall round every castle's region; it always stands at its top level (a castle falls in one go, the wall has no health). */
  private drawWalls(): void {
    for (const r of this.layout.regions) {
      if (r.seat === null || !r.color) continue;
      const ring = new WallRing(this, toWorld(r.origin), r.corner, r.color, this.color);
      ring.setLevel(3);
      this.walls.set(r.seat, ring);
    }
  }

  private drawOtherCastles(): void {
    for (const r of this.layout.regions) {
      if (r.seat === null || r.seat === this.mySeat || !r.color) continue;
      const base = toWorld(r.origin);
      const x = base.x + CASTLE.x, y = base.y + CASTLE.y;
      this.terrain.shade(x, y - 6, 470, 130);
      const image = this.add.image(x, y, `castle-${r.color}`).setOrigin(0.5, 1).setScale(CASTLE.scale).setDepth(y);
      const seat = r.seat;
      image.setInteractive({ useHandCursor: true }).on('pointerup', () => this.select({ kind: 'enemy', seat }));
      const castle = { image, name: r.name ?? '', color: r.color };
      this.otherCastles.set(r.seat, castle);
      this.setEnemySign(r.seat, castle, false);
    }
  }

  // ---- camera ------------------------------------------------------------------------------

  /** Drag (or WASD / arrows) to look around, wheel to zoom; starts on our own castle. */
  /**
   * One frame of the whole map, zoomed all the way out, drawn while the clouds still cover it: whatever is first drawn then (the far decorations, the
   * other corners, the batches grown to their size) costs that frame instead of the player's first zoom out (a ~20 ms frame the first time, 6 after).
   */
  private warmFarView(then: () => void): void {
    const cam = this.cameras.main, zoom = cam.zoom, x = cam.scrollX, y = cam.scrollY;
    const topLeft = toWorld({ x: 0, y: 0 }), half = (this.layout.size * TILE) / 2;
    cam.setZoom(this.minZoom()).centerOn(topLeft.x + half, topLeft.y + half);
    this.events.once(Phaser.Scenes.Events.RENDER, () => { cam.setZoom(zoom).setScroll(x, y); then(); });
  }

  private setupCamera(): void {
    const cam = this.cameras.main;
    const topLeft = toWorld({ x: 0, y: 0 });
    const size = this.layout.size * TILE;
    const pad = WATER_PAD * TILE;
    cam.setBounds(topLeft.x - pad, topLeft.y - pad, size + 2 * pad, size + 2 * pad);
    this.centerOnCastle();
    // The canvas is the whole window: when it changes size, keep the map filling it.
    // (the same part of the map stays in the middle when the window changes shape: a phone being turned)
    this.scale.on('resize', () => {
      cam.setZoom(Math.max(cam.zoom, this.minZoom()));
      if (this.viewCenter) cam.centerOn(this.viewCenter.x, this.viewCenter.y);
    });

    // A click on empty ground (nothing under the pointer, not a drag) closes the open window.
    this.input.on('pointerup', (p: Phaser.Input.Pointer, over: unknown[]) => {
      if (!this.dragged && over.length === 0 && Math.hypot(p.x - p.downX, p.y - p.downY) < (p.wasTouch ? 12 : 6)) this.onDeselect();
    });

    let drag: { x: number; y: number; scrollX: number; scrollY: number } | null = null;
    // Touch: one finger drags the map, two fingers pinch to zoom (the point between them stays where it is). A finger has to move further than a mouse
    // before it counts as a drag, so a tap on a building is not taken for a drag.
    this.input.addPointer(1);
    let pinch: { dist: number; zoom: number; anchor: { x: number; y: number } } | null = null;
    const startDrag = (p: Phaser.Input.Pointer) => { drag = { x: p.x, y: p.y, scrollX: cam.scrollX, scrollY: cam.scrollY }; this.dragVelocity = { x: 0, y: 0 }; this.lastMove = { x: p.x, y: p.y, t: performance.now() }; };
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      startDrag(p);
      this.dragged = false;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const p1 = this.input.pointer1, p2 = this.input.pointer2;
      if (p1.isDown && p2.isDown) {
        const dist = Math.max(1, Math.hypot(p1.x - p2.x, p1.y - p2.y));
        const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        this.dragged = true;
        drag = null;
        if (!pinch) { pinch = { dist, zoom: cam.zoom, anchor: cam.getWorldPoint(mid.x, mid.y) }; return; }
        cam.setZoom(Phaser.Math.Clamp(pinch.zoom * dist / pinch.dist, this.minZoom(), MAX_ZOOM));
        cam.preRender();
        const at = cam.getWorldPoint(mid.x, mid.y);
        cam.setScroll(cam.scrollX + pinch.anchor.x - at.x, cam.scrollY + pinch.anchor.y - at.y);
        return;
      }
      if (!drag || !p.isDown) return;
      const dx = p.x - drag.x, dy = p.y - drag.y;
      if (!this.dragged && Math.hypot(dx, dy) < (p.wasTouch ? 12 : 6)) return; // a click, not a drag
      this.dragged = true;
      cam.setScroll(drag.scrollX - dx / cam.zoom, drag.scrollY - dy / cam.zoom);
      if (p.wasTouch && this.lastMove) {
        const now = performance.now(), dtm = Math.max(8, now - this.lastMove.t);
        this.dragVelocity = { x: 0.6 * this.dragVelocity.x + 0.4 * ((p.x - this.lastMove.x) / dtm) * 1000, y: 0.6 * this.dragVelocity.y + 0.4 * ((p.y - this.lastMove.y) / dtm) * 1000 };
        this.lastMove = { x: p.x, y: p.y, t: now };
      }
    });
    this.input.on('pointerup', () => {
      // a flick glides on; a drag that was held still before the lift does not
      if (this.lastMove && performance.now() - this.lastMove.t > 90) this.dragVelocity = { x: 0, y: 0 };
      if (pinch) this.dragVelocity = { x: 0, y: 0 };
      drag = null;
      pinch = null;
      // One finger of a pinch is still down: it carries on as a drag from where it is (without the map jumping).
      const left = [this.input.pointer1, this.input.pointer2].find((q) => q.isDown);
      if (left) startDrag(left);
    });
    // A drag that is let go of over the UI never reaches the canvas: end it here.
    const endDrag = () => { drag = null; };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('blur', endDrag);
    const unhook = () => { window.removeEventListener('pointerup', endDrag); window.removeEventListener('blur', endDrag); };
    this.events.once('shutdown', unhook);
    this.events.once('destroy', unhook); // (game.destroy() ends a scene with 'destroy' only: without this each match left two window listeners and the whole scene behind)
    this.input.on('wheel', (p: Phaser.Input.Pointer, _over: unknown, _dx: number, dy: number) => {
      const before = cam.getWorldPoint(p.x, p.y);
      cam.setZoom(Phaser.Math.Clamp(cam.zoom * (dy > 0 ? 0.88 : 1.14), this.minZoom(), MAX_ZOOM));
      cam.preRender(); // update the view matrix before measuring again
      const after = cam.getWorldPoint(p.x, p.y);
      cam.setScroll(cam.scrollX + before.x - after.x, cam.scrollY + before.y - after.y);
    });

    // No key capture: the panel's inputs keep their keys.
    const kb = this.input.keyboard;
    if (kb) {
      this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT', false) as Record<string, Phaser.Input.Keyboard.Key>;
      kb.on('keydown-SPACE', () => { if (!typingInPanel()) this.centerOnCastle(); });
    }
  }

  /** The + / − buttons: one step in or out about the middle of the view. */
  zoomStep(dir: number): void {
    const cam = this.cameras.main;
    cam.setZoom(Phaser.Math.Clamp(cam.zoom * (dir > 0 ? 1.25 : 0.8), this.minZoom(), MAX_ZOOM));
  }

  /** The map keeps gliding for a moment after a finger lets go (a flick), slowing down by itself. */
  private glide(dt: number): void {
    if (this.dragVelocity.x === 0 && this.dragVelocity.y === 0) return;
    const cam = this.cameras.main;
    cam.setScroll(cam.scrollX - (this.dragVelocity.x * dt) / cam.zoom, cam.scrollY - (this.dragVelocity.y * dt) / cam.zoom);
    const f = Math.pow(0.0025, dt); // about 95 % of the speed gone after half a second
    this.dragVelocity.x *= f; this.dragVelocity.y *= f;
    if (Math.hypot(this.dragVelocity.x, this.dragVelocity.y) < 12) this.dragVelocity = { x: 0, y: 0 };
  }

  private panWithKeys(dt: number): void {
    if (typingInPanel()) return;
    const k = this.keys;
    const x = (k.D?.isDown || k.RIGHT?.isDown ? 1 : 0) - (k.A?.isDown || k.LEFT?.isDown ? 1 : 0);
    const y = (k.S?.isDown || k.DOWN?.isDown ? 1 : 0) - (k.W?.isDown || k.UP?.isDown ? 1 : 0);
    if (x === 0 && y === 0) return;
    const cam = this.cameras.main;
    cam.setScroll(cam.scrollX + (x * PAN_SPEED * dt) / cam.zoom, cam.scrollY + (y * PAN_SPEED * dt) / cam.zoom);
  }

  // ---- buildings ---------------------------------------------------------------------------

  private createSite(type: BuildingType): void {
    const site = SITES[type];
    const { x, y } = site.center;
    const zone = this.add.zone(x, y, site.area.w, site.area.h).setInteractive({ useHandCursor: true });
    zone.on('pointerup', () => this.select({ kind: 'building', type }));
    const dust = this.add.sprite(x, y, 'dust').setScale(2).setDepth(9_000).setVisible(false);
    this.buildings.set(type, { level: 0, sprites: [], dust });
  }

  private updateBuilding(b: BuildingView, s: CastleView): void {
    const slot = this.buildings.get(b.type)!;
    const site = SITES[b.type];
    if (slot.level !== b.level) {
      if (slot.level > 0 && b.level > slot.level) { this.fx.sparkle(site.center.x, site.center.y, true); sfx.play('upgrade', hearing(this, site.center.x, site.center.y)); } // it has grown
      for (const sprite of slot.sprites) sprite.destroy();
      this.chimneys.clear(b.type);
      const art = drawBuilding(this, b.type, b.level, this.color, NO_OFFSET, (k) => k, this.chimneys, b.type);
      slot.sprites = art.sprites;
      this.workers.setBlocks(b.type, art.feet);
      this.workers.setLevel(b.type, b.level);
      slot.level = b.level;
    }

    const workers = s.jobs.find((j) => j.job === b.worker)?.count ?? 0;
    const upgrading = b.upgradeRemaining !== null;
    slot.dust.setVisible(upgrading);
    if (upgrading && !slot.dust.anims.isPlaying) slot.dust.play('dust');
    this.labels.set(`building:${b.type}`, {
      x: signSpot(b.type, b.level).x, y: signSpot(b.type, b.level).y, anchor: 'top', minZoom: 0.5, html: buildingSign(b, workers),
    });
  }

}

/** True while the player types in the side panel (keys then belong to the input, not the camera). */
function typingInPanel(): boolean {
  const el = document.activeElement;
  return !!el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
}
