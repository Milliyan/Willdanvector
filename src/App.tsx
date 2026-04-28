import { useCallback, useEffect, useRef, useState } from "react";

type Screen = "intro" | "playing" | "paused" | "gameover";
type EnemyKind = "hunter" | "weaver" | "brute" | "splitter" | "turret" | "shard";
type ParticleKind = "spark" | "dot";

type Vec = {
  x: number;
  y: number;
};

type Player = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  radius: number;
  fireCooldown: number;
  invulnerable: number;
};

type Bullet = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  radius: number;
  damage: number;
  hue: number;
};

type Enemy = {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  hue: number;
  value: number;
  turn: number;
  age: number;
  cooldown: number;
};

type EnemyShot = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  radius: number;
  hue: number;
};

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  radius: number;
  hue: number;
  kind: ParticleKind;
};

type Orb = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  radius: number;
  value: number;
  hue: number;
};

type Shockwave = {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  radius: number;
  maxRadius: number;
  hue: number;
};

type FloatingText = {
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  text: string;
  hue: number;
  size: number;
};

type Stick = {
  id: number;
  origin: Vec;
  current: Vec;
  value: Vec;
};

type InputState = {
  keys: Set<string>;
  pointer: {
    x: number;
    y: number;
    down: boolean;
    active: boolean;
  };
  moveStick: Stick | null;
  aimStick: Stick | null;
};

type Star = {
  x: number;
  y: number;
  depth: number;
  hue: number;
};

type GameState = {
  width: number;
  height: number;
  dpr: number;
  time: number;
  lastTime: number;
  screen: Screen;
  score: number;
  highScore: number;
  wave: number;
  lives: number;
  multiplier: number;
  multiplierTimer: number;
  combo: number;
  comboProgress: number;
  spawnTimer: number;
  hudTimer: number;
  player: Player;
  bullets: Bullet[];
  enemies: Enemy[];
  enemyShots: EnemyShot[];
  particles: Particle[];
  orbs: Orb[];
  shockwaves: Shockwave[];
  texts: FloatingText[];
  input: InputState;
  stars: Star[];
  shake: number;
  flash: number;
  idCounter: number;
  audio: NeonAudioEngine | null;
};

type HudState = {
  score: number;
  highScore: number;
  multiplier: number;
  multiplierTimer: number;
  wave: number;
  lives: number;
  enemies: number;
};

const HIGH_SCORE_KEY = "willdan-vector-high-score";
const TWO_PI = Math.PI * 2;
const MAX_PARTICLES = 950;

const emptyHud: HudState = {
  score: 0,
  highScore: 0,
  multiplier: 1,
  multiplierTimer: 0,
  wave: 1,
  lives: 3,
  enemies: 0,
};

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function length(x: number, y: number) {
  return Math.hypot(x, y);
}

function normalize(x: number, y: number): Vec {
  const len = Math.hypot(x, y);
  if (len < 0.0001) {
    return { x: 0, y: 0 };
  }
  return { x: x / len, y: y / len };
}

function randomRange(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function readHighScore() {
  try {
    return Number(localStorage.getItem(HIGH_SCORE_KEY) || 0);
  } catch {
    return 0;
  }
}

function saveHighScore(score: number) {
  try {
    localStorage.setItem(HIGH_SCORE_KEY, String(Math.floor(score)));
  } catch {
    // Storage can be unavailable in private browser contexts.
  }
}

class NeonAudioEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  private sfx: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private schedulerId: number | null = null;
  private nextNoteTime = 0;
  private step = 0;
  private muted = false;
  private started = false;
  private padOscillators: OscillatorNode[] = [];

  isMuted() {
    return this.muted;
  }

  isStarted() {
    return this.started;
  }

  async start() {
    if (this.muted) {
      return;
    }
    const context = this.ensureContext();
    if (!context || !this.master) {
      return;
    }
    if (context.state === "suspended") {
      await context.resume();
    }
    this.started = true;
    this.master.gain.cancelScheduledValues(context.currentTime);
    this.master.gain.setTargetAtTime(0.92, context.currentTime, 0.05);
    this.beginMusic();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (!this.context || !this.master) {
      return;
    }
    const now = this.context.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(muted ? 0 : 0.92, now, 0.05);
  }

  dispose() {
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
    for (const oscillator of this.padOscillators) {
      try {
        oscillator.stop();
      } catch {
        // Oscillators can already be stopped during hot reloads.
      }
    }
    this.padOscillators = [];
    if (this.context && this.context.state !== "closed") {
      void this.context.close();
    }
    this.context = null;
    this.master = null;
    this.music = null;
    this.sfx = null;
    this.noise = null;
    this.started = false;
  }

  playShot(multiplier: number) {
    if (!this.canPlay() || !this.context || !this.sfx) {
      return;
    }
    const now = this.context.currentTime;
    const lift = Math.min(300, multiplier * 14);
    this.scheduleTone(this.sfx, now, 520 + lift, 0.055, "square", 0.035, 980 + lift, 2600);
    this.scheduleNoise(this.sfx, now, 0.035, 0.018, "highpass", 5200);
  }

  playEnemyShot() {
    if (!this.canPlay() || !this.context || !this.sfx) {
      return;
    }
    const now = this.context.currentTime;
    this.scheduleTone(this.sfx, now, 260, 0.12, "sawtooth", 0.045, 150, 1400);
    this.scheduleTone(this.sfx, now + 0.015, 392, 0.08, "triangle", 0.026, 260, 1800);
  }

  playExplosion(radius: number, hue: number) {
    if (!this.canPlay() || !this.context || !this.sfx) {
      return;
    }
    const now = this.context.currentTime;
    const size = clamp(radius / 24, 0.45, 1.45);
    const color = 620 + (hue % 180) * 2;
    this.scheduleNoise(this.sfx, now, 0.22 + size * 0.12, 0.1 * size, "lowpass", color);
    this.scheduleTone(this.sfx, now, 96 + randomRange(-8, 8), 0.28 + size * 0.12, "sine", 0.08 * size, 36, 220);
    if (size > 0.9) {
      this.scheduleTone(this.sfx, now + 0.03, 48, 0.46, "triangle", 0.06 * size, 28, 180);
    }
  }

  playPickup(multiplier: number) {
    if (!this.canPlay() || !this.context || !this.sfx) {
      return;
    }
    const now = this.context.currentTime;
    const base = 520 + Math.min(240, multiplier * 8);
    for (let i = 0; i < 3; i += 1) {
      this.scheduleTone(this.sfx, now + i * 0.032, base * semitone(i * 4), 0.095, "triangle", 0.04, undefined, 3800);
    }
  }

  playDamage() {
    if (!this.canPlay() || !this.context || !this.sfx) {
      return;
    }
    const now = this.context.currentTime;
    this.scheduleNoise(this.sfx, now, 0.62, 0.2, "lowpass", 760);
    this.scheduleTone(this.sfx, now, 170, 0.72, "sawtooth", 0.16, 32, 520);
    this.scheduleTone(this.sfx, now + 0.08, 74, 0.44, "triangle", 0.09, 42, 300);
  }

  playWave(wave: number) {
    if (!this.canPlay() || !this.context || !this.sfx) {
      return;
    }
    const now = this.context.currentTime;
    const root = 220 * semitone((wave % 4) * 2);
    for (const [index, interval] of [0, 7, 12, 19].entries()) {
      this.scheduleTone(this.sfx, now + index * 0.045, root * semitone(interval), 0.42, "sawtooth", 0.035, undefined, 2400);
    }
  }

  private ensureContext() {
    if (this.context) {
      return this.context;
    }
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) {
      return null;
    }

    const context = new AudioCtor();
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 18;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;

    const master = context.createGain();
    master.gain.value = this.muted ? 0 : 0.92;
    const music = context.createGain();
    const sfx = context.createGain();
    music.gain.value = 0.28;
    sfx.gain.value = 0.78;

    music.connect(compressor);
    sfx.connect(compressor);
    compressor.connect(master);
    master.connect(context.destination);

    this.context = context;
    this.master = master;
    this.music = music;
    this.sfx = sfx;
    this.noise = this.createNoiseBuffer(context);
    return context;
  }

  private createNoiseBuffer(context: AudioContext) {
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      data[i] = randomRange(-1, 1);
    }
    return buffer;
  }

  private beginMusic() {
    if (!this.context || this.schedulerId !== null) {
      return;
    }
    this.createPad();
    this.nextNoteTime = this.context.currentTime + 0.08;
    this.step = 0;
    this.schedulerId = window.setInterval(() => this.scheduleMusic(), 60);
  }

  private createPad() {
    if (!this.context || !this.music || this.padOscillators.length > 0) {
      return;
    }
    const filter = this.context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 720;
    filter.Q.value = 0.8;
    const gain = this.context.createGain();
    gain.gain.value = 0.035;
    filter.connect(gain);
    gain.connect(this.music);

    for (const [index, frequency] of [55, 82.41, 110].entries()) {
      const oscillator = this.context.createOscillator();
      oscillator.type = index === 1 ? "triangle" : "sawtooth";
      oscillator.frequency.value = frequency;
      oscillator.detune.value = index === 2 ? 7 : -5;
      oscillator.connect(filter);
      oscillator.start();
      this.padOscillators.push(oscillator);
    }
  }

  private scheduleMusic() {
    if (!this.context || !this.music) {
      return;
    }
    const sixteenth = 60 / 144 / 4;
    while (this.nextNoteTime < this.context.currentTime + 0.24) {
      this.scheduleMusicStep(this.nextNoteTime, this.step);
      this.nextNoteTime += sixteenth;
      this.step += 1;
    }
  }

  private scheduleMusicStep(time: number, step: number) {
    if (!this.music) {
      return;
    }
    const root = step % 128 < 64 ? 55 : step % 128 < 96 ? 51.91 : 61.74;
    if (step % 16 === 0) {
      this.scheduleKick(time, 1);
    }
    if (step % 16 === 8) {
      this.scheduleKick(time, 0.72);
    }
    if (step % 8 === 4) {
      this.scheduleNoise(this.music, time, 0.12, 0.04, "highpass", 1800);
    }
    if (step % 2 === 1) {
      this.scheduleNoise(this.music, time, 0.035, 0.018, "highpass", 7200);
    }
    if (step % 4 === 0) {
      const pattern = [0, 0, 7, 0, 10, 7, 12, 7];
      const note = pattern[Math.floor(step / 4) % pattern.length];
      this.scheduleTone(this.music, time, root * semitone(note), 0.22, "sawtooth", 0.05, undefined, 520);
    }
    if (step % 2 === 0) {
      const arp = [12, 15, 19, 22, 24, 22, 19, 15];
      const note = arp[Math.floor(step / 2) % arp.length];
      this.scheduleTone(this.music, time, root * 4 * semitone(note), 0.08, "triangle", 0.022, undefined, 4200);
    }
  }

  private scheduleKick(time: number, strength: number) {
    if (!this.music) {
      return;
    }
    this.scheduleTone(this.music, time, 92, 0.24, "sine", 0.13 * strength, 38, 260);
    this.scheduleNoise(this.music, time, 0.035, 0.025 * strength, "lowpass", 900);
  }

  private scheduleTone(
    output: AudioNode,
    time: number,
    frequency: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    endFrequency?: number,
    filterFrequency?: number,
  ) {
    if (!this.context) {
      return;
    }
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(1, frequency), time);
    if (endFrequency) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), time + duration);
    }

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    if (filterFrequency) {
      const filter = this.context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(filterFrequency, time);
      oscillator.connect(filter);
      filter.connect(gain);
    } else {
      oscillator.connect(gain);
    }
    gain.connect(output);
    oscillator.start(time);
    oscillator.stop(time + duration + 0.03);
  }

  private scheduleNoise(output: AudioNode, time: number, duration: number, volume: number, filterType: BiquadFilterType, frequency: number) {
    if (!this.context || !this.noise) {
      return;
    }
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    source.buffer = this.noise;
    filter.type = filterType;
    filter.frequency.setValueAtTime(frequency, time);
    filter.Q.value = 0.7;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(output);
    source.start(time);
    source.stop(time + duration + 0.02);
  }

  private canPlay() {
    return Boolean(this.context && this.started && !this.muted);
  }
}

function semitone(steps: number) {
  return Math.pow(2, steps / 12);
}

function createGame(): GameState {
  return {
    width: 1280,
    height: 720,
    dpr: 1,
    time: 0,
    lastTime: 0,
    screen: "intro",
    score: 0,
    highScore: readHighScore(),
    wave: 1,
    lives: 3,
    multiplier: 1,
    multiplierTimer: 0,
    combo: 0,
    comboProgress: 0,
    spawnTimer: 0.6,
    hudTimer: 0,
    player: {
      x: 640,
      y: 360,
      vx: 0,
      vy: 0,
      angle: -Math.PI / 2,
      radius: 14,
      fireCooldown: 0,
      invulnerable: 0,
    },
    bullets: [],
    enemies: [],
    enemyShots: [],
    particles: [],
    orbs: [],
    shockwaves: [],
    texts: [],
    input: {
      keys: new Set<string>(),
      pointer: { x: 640, y: 360, down: false, active: false },
      moveStick: null,
      aimStick: null,
    },
    stars: [],
    shake: 0,
    flash: 0,
    idCounter: 1,
    audio: null,
  };
}

function resetRun(game: GameState) {
  const highScore = Math.max(game.highScore, readHighScore());
  game.time = 0;
  game.lastTime = performance.now();
  game.score = 0;
  game.highScore = highScore;
  game.wave = 1;
  game.lives = 3;
  game.multiplier = 1;
  game.multiplierTimer = 0;
  game.combo = 0;
  game.comboProgress = 0;
  game.spawnTimer = 0.75;
  game.hudTimer = 0;
  game.player = {
    x: game.width / 2,
    y: game.height / 2,
    vx: 0,
    vy: 0,
    angle: -Math.PI / 2,
    radius: 14,
    fireCooldown: 0,
    invulnerable: 1.2,
  };
  game.bullets = [];
  game.enemies = [];
  game.enemyShots = [];
  game.particles = [];
  game.orbs = [];
  game.shockwaves = [];
  game.texts = [];
  game.shake = 0;
  game.flash = 0;
  game.input.keys.clear();
  game.input.pointer.down = false;
  game.input.pointer.active = false;
  game.input.moveStick = null;
  game.input.aimStick = null;

  addText(game, game.width / 2, game.height / 2 - 80, "WAVE 1", 188, 30);
  spawnShockwave(game, game.width / 2, game.height / 2, 190, 190, 0.75);
}

function resizeGame(game: GameState, canvas: HTMLCanvasElement) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = window.innerWidth;
  const height = window.innerHeight;
  game.width = width;
  game.height = height;
  game.dpr = dpr;
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  if (game.screen === "intro") {
    game.player.x = width / 2;
    game.player.y = height / 2;
  } else {
    game.player.x = clamp(game.player.x, game.player.radius, width - game.player.radius);
    game.player.y = clamp(game.player.y, game.player.radius, height - game.player.radius);
  }
  game.input.pointer.x = width / 2;
  game.input.pointer.y = height / 2;
  game.stars = Array.from({ length: Math.floor(clamp((width * height) / 15000, 45, 140)) }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    depth: randomRange(0.25, 1),
    hue: Math.random() > 0.5 ? 186 : 292,
  }));
}

function getHud(game: GameState): HudState {
  return {
    score: Math.floor(game.score),
    highScore: Math.floor(game.highScore),
    multiplier: game.multiplier,
    multiplierTimer: game.multiplierTimer,
    wave: game.wave,
    lives: game.lives,
    enemies: game.enemies.length,
  };
}

function addScore(game: GameState, amount: number) {
  game.score += amount;
  if (game.score > game.highScore) {
    game.highScore = game.score;
  }
}

function addParticle(game: GameState, particle: Particle) {
  game.particles.push(particle);
  if (game.particles.length > MAX_PARTICLES) {
    game.particles.splice(0, game.particles.length - MAX_PARTICLES);
  }
}

function spawnExplosion(game: GameState, x: number, y: number, hue: number, count: number, power: number) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * TWO_PI;
    const speed = randomRange(power * 0.2, power);
    const maxLife = randomRange(0.35, 0.95);
    addParticle(game, {
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: maxLife,
      maxLife,
      radius: randomRange(1.3, 4.6),
      hue: hue + randomRange(-16, 16),
      kind: Math.random() > 0.28 ? "spark" : "dot",
    });
  }
}

function spawnShockwave(game: GameState, x: number, y: number, radius: number, hue: number, life = 0.5) {
  game.shockwaves.push({
    x,
    y,
    life,
    maxLife: life,
    radius: 8,
    maxRadius: radius,
    hue,
  });
}

function addText(game: GameState, x: number, y: number, text: string, hue: number, size = 18) {
  game.texts.push({
    x,
    y,
    vy: -34,
    life: 0.9,
    maxLife: 0.9,
    text,
    hue,
    size,
  });
}

function spawnOrbs(game: GameState, x: number, y: number, hue: number, count: number) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * TWO_PI;
    const speed = randomRange(80, 270);
    game.orbs.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: randomRange(5.5, 8),
      radius: randomRange(4, 7),
      value: 18,
      hue,
    });
  }
}

function spawnEnemy(game: GameState, forcedKind?: EnemyKind, xOverride?: number, yOverride?: number) {
  const maxEnemies = Math.floor(clamp(18 + game.wave * 4.5 + game.time * 0.08, 20, 88));
  if (!forcedKind && game.enemies.length >= maxEnemies) {
    return;
  }

  const kind = forcedKind || pickEnemyKind(game.wave);
  const margin = 72;
  let x = xOverride ?? 0;
  let y = yOverride ?? 0;
  if (xOverride === undefined || yOverride === undefined) {
    const edge = Math.floor(Math.random() * 4);
    if (edge === 0) {
      x = randomRange(-margin, game.width + margin);
      y = -margin;
    } else if (edge === 1) {
      x = game.width + margin;
      y = randomRange(-margin, game.height + margin);
    } else if (edge === 2) {
      x = randomRange(-margin, game.width + margin);
      y = game.height + margin;
    } else {
      x = -margin;
      y = randomRange(-margin, game.height + margin);
    }
  }

  const stats = getEnemyStats(kind, game.wave);
  const enemy: Enemy = {
    id: game.idCounter,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    angle: Math.random() * TWO_PI,
    radius: stats.radius,
    hp: stats.hp,
    maxHp: stats.hp,
    speed: stats.speed,
    hue: stats.hue,
    value: stats.value,
    turn: stats.turn,
    age: 0,
    cooldown: randomRange(0.7, 1.8),
  };
  game.idCounter += 1;
  game.enemies.push(enemy);
  spawnShockwave(game, x, y, enemy.radius * 3.2, enemy.hue, 0.35);
}

function pickEnemyKind(wave: number): EnemyKind {
  const roll = Math.random();
  if (wave < 2) {
    return roll < 0.82 ? "hunter" : "weaver";
  }
  if (wave < 4) {
    if (roll < 0.48) return "hunter";
    if (roll < 0.75) return "weaver";
    if (roll < 0.9) return "splitter";
    return "brute";
  }
  if (roll < 0.36) return "hunter";
  if (roll < 0.58) return "weaver";
  if (roll < 0.76) return "splitter";
  if (roll < 0.9) return "turret";
  return "brute";
}

function getEnemyStats(kind: EnemyKind, wave: number) {
  const speedBoost = Math.min(42, wave * 3.3);
  switch (kind) {
    case "hunter":
      return { radius: 14, hp: 1, speed: 116 + speedBoost, hue: 322, value: 80, turn: randomRange(-3.8, 3.8) };
    case "weaver":
      return { radius: 16, hp: 2, speed: 92 + speedBoost * 0.75, hue: 188, value: 135, turn: randomRange(-4.5, 4.5) };
    case "brute":
      return { radius: 24, hp: 6 + Math.floor(wave / 4), speed: 54 + speedBoost * 0.42, hue: 36, value: 290, turn: randomRange(-1.4, 1.4) };
    case "splitter":
      return { radius: 19, hp: 3, speed: 76 + speedBoost * 0.55, hue: 276, value: 190, turn: randomRange(-2.5, 2.5) };
    case "turret":
      return { radius: 18, hp: 2 + Math.floor(wave / 5), speed: 48 + speedBoost * 0.35, hue: 8, value: 165, turn: randomRange(-2.2, 2.2) };
    case "shard":
      return { radius: 10, hp: 1, speed: 176 + speedBoost, hue: 284, value: 55, turn: randomRange(-6, 6) };
  }
}

function updateGame(game: GameState, dt: number) {
  game.time += dt;
  game.shake = Math.max(0, game.shake - dt * 26);
  game.flash = Math.max(0, game.flash - dt * 3.2);

  updatePlayer(game, dt);
  updateSpawning(game, dt);
  updateBullets(game, dt);
  updateEnemies(game, dt);
  updateEnemyShots(game, dt);
  updateOrbs(game, dt);
  resolveCollisions(game);
  updateEffects(game, dt);
  updateMultiplier(game, dt);
}

function updateAttract(game: GameState, dt: number) {
  game.time += dt * 0.55;
  game.shake = Math.max(0, game.shake - dt * 20);
  game.flash = Math.max(0, game.flash - dt * 2);
  updateEffects(game, dt);
}

function updatePlayer(game: GameState, dt: number) {
  const player = game.player;
  const controls = readControls(game);
  const acceleration = 1880;
  const friction = Math.pow(0.0009, dt);
  player.vx = (player.vx + controls.move.x * acceleration * dt) * friction;
  player.vy = (player.vy + controls.move.y * acceleration * dt) * friction;

  const speed = length(player.vx, player.vy);
  const maxSpeed = 292;
  if (speed > maxSpeed) {
    player.vx = (player.vx / speed) * maxSpeed;
    player.vy = (player.vy / speed) * maxSpeed;
  }

  player.x += player.vx * dt;
  player.y += player.vy * dt;
  player.x = clamp(player.x, player.radius + 7, game.width - player.radius - 7);
  player.y = clamp(player.y, player.radius + 7, game.height - player.radius - 7);

  if (length(controls.aim.x, controls.aim.y) > 0.08) {
    player.angle = Math.atan2(controls.aim.y, controls.aim.x);
  }

  player.fireCooldown -= dt;
  if (controls.fire && player.fireCooldown <= 0) {
    fireBullet(game);
  }

  if (player.invulnerable > 0) {
    player.invulnerable -= dt;
  }

  if (speed > 25) {
    const rear = player.angle + Math.PI;
    addParticle(game, {
      x: player.x + Math.cos(rear) * 11 + randomRange(-3, 3),
      y: player.y + Math.sin(rear) * 11 + randomRange(-3, 3),
      vx: -player.vx * 0.18 + randomRange(-20, 20),
      vy: -player.vy * 0.18 + randomRange(-20, 20),
      life: 0.22,
      maxLife: 0.22,
      radius: randomRange(1.2, 2.7),
      hue: 186 + randomRange(-20, 34),
      kind: "dot",
    });
  }
}

function readControls(game: GameState) {
  const keys = game.input.keys;
  let moveX = 0;
  let moveY = 0;
  let keyboardMoveActive = false;
  if (keys.has("KeyW")) moveY -= 1;
  if (keys.has("KeyS")) moveY += 1;
  if (keys.has("KeyA")) moveX -= 1;
  if (keys.has("KeyD")) moveX += 1;
  keyboardMoveActive = moveX !== 0 || moveY !== 0;

  if (game.input.moveStick) {
    moveX += game.input.moveStick.value.x;
    moveY += game.input.moveStick.value.y;
    keyboardMoveActive = true;
  }

  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const pad = Array.from(pads).find(Boolean);
  let padMoveActive = false;
  if (pad) {
    const lx = deadzone(pad.axes[0] || 0);
    const ly = deadzone(pad.axes[1] || 0);
    moveX += lx;
    moveY += ly;
    padMoveActive = Math.hypot(lx, ly) > 0.01;
  }

  const arrowX = (keys.has("ArrowLeft") ? -1 : 0) + (keys.has("ArrowRight") ? 1 : 0);
  const arrowY = (keys.has("ArrowUp") ? -1 : 0) + (keys.has("ArrowDown") ? 1 : 0);
  if (!keyboardMoveActive && !padMoveActive && (arrowX !== 0 || arrowY !== 0)) {
    moveX += arrowX;
    moveY += arrowY;
  }

  const move = normalize(moveX, moveY);
  let aimX = 0;
  let aimY = 0;
  let fire = false;

  aimX += arrowX;
  aimY += arrowY;
  if (keys.has("KeyI")) aimY -= 1;
  if (keys.has("KeyK")) aimY += 1;
  if (keys.has("KeyJ")) aimX -= 1;
  if (keys.has("KeyL")) aimX += 1;
  if (aimX !== 0 || aimY !== 0) {
    fire = true;
  }

  if (pad) {
    const rx = deadzone(pad.axes[2] || 0);
    const ry = deadzone(pad.axes[3] || 0);
    if (Math.hypot(rx, ry) > 0.18) {
      aimX = rx;
      aimY = ry;
      fire = true;
    }
    if (pad.buttons[7]?.pressed || pad.buttons[0]?.pressed) {
      fire = true;
    }
  }

  if (game.input.aimStick) {
    aimX = game.input.aimStick.value.x;
    aimY = game.input.aimStick.value.y;
    fire = length(aimX, aimY) > 0.2;
  } else if (aimX === 0 && aimY === 0 && game.input.pointer.active) {
    const dx = game.input.pointer.x - game.player.x;
    const dy = game.input.pointer.y - game.player.y;
    if (length(dx, dy) > 18) {
      aimX = dx;
      aimY = dy;
    }
  }

  if (keys.has("Space") || game.input.pointer.down) {
    fire = true;
  }

  const aim = normalize(aimX, aimY);
  if (length(aim.x, aim.y) < 0.01) {
    return { move, aim: { x: Math.cos(game.player.angle), y: Math.sin(game.player.angle) }, fire };
  }
  return { move, aim, fire };
}

function deadzone(value: number) {
  const zone = 0.16;
  if (Math.abs(value) < zone) return 0;
  return Math.sign(value) * ((Math.abs(value) - zone) / (1 - zone));
}

function fireBullet(game: GameState) {
  const player = game.player;
  const dirX = Math.cos(player.angle);
  const dirY = Math.sin(player.angle);
  const muzzleX = player.x + dirX * 20;
  const muzzleY = player.y + dirY * 20;
  const bulletSpeed = 720;
  const empowered = game.multiplier >= 10;
  game.bullets.push({
    x: muzzleX,
    y: muzzleY,
    vx: dirX * bulletSpeed + player.vx * 0.22,
    vy: dirY * bulletSpeed + player.vy * 0.22,
    life: empowered ? 0.88 : 0.74,
    radius: empowered ? 5.4 : 4.3,
    damage: empowered ? 1.15 : 1,
    hue: empowered ? 292 : 184,
  });

  if (game.multiplier >= 18 && game.bullets.length < 160) {
    const side = 0.1;
    for (const offset of [-side, side]) {
      const ax = Math.cos(player.angle + offset);
      const ay = Math.sin(player.angle + offset);
      game.bullets.push({
        x: player.x + ax * 18,
        y: player.y + ay * 18,
        vx: ax * (bulletSpeed * 0.92),
        vy: ay * (bulletSpeed * 0.92),
        life: 0.58,
        radius: 3.1,
        damage: 0.65,
        hue: 312,
      });
    }
  }

  player.fireCooldown = Math.max(0.048, 0.09 - Math.min(game.multiplier, 22) * 0.0014);
  game.shake = Math.max(game.shake, 0.9);
  game.audio?.playShot(game.multiplier);
  for (let i = 0; i < 3; i += 1) {
    addParticle(game, {
      x: muzzleX,
      y: muzzleY,
      vx: dirX * randomRange(70, 170) + randomRange(-35, 35),
      vy: dirY * randomRange(70, 170) + randomRange(-35, 35),
      life: 0.18,
      maxLife: 0.18,
      radius: randomRange(1.4, 2.8),
      hue: 184 + randomRange(-18, 24),
      kind: "spark",
    });
  }
}

function updateSpawning(game: GameState, dt: number) {
  const nextWave = Math.floor(game.time / 28) + 1;
  if (nextWave > game.wave) {
    game.wave = nextWave;
    game.spawnTimer = 0.2;
    addText(game, game.width / 2, 92, `WAVE ${game.wave}`, 188, 28);
    game.audio?.playWave(game.wave);
    spawnShockwave(game, game.width / 2, game.height / 2, Math.min(game.width, game.height) * 0.6, 190, 0.7);
    game.flash = Math.max(game.flash, 0.32);
    for (let i = 0; i < Math.min(5 + game.wave, 12); i += 1) {
      spawnEnemy(game);
    }
  }

  game.spawnTimer -= dt;
  const spawnEvery = clamp(0.86 - game.wave * 0.055 - game.time * 0.0021, 0.16, 0.86);
  if (game.spawnTimer <= 0) {
    const burst = game.wave > 5 && Math.random() < 0.16 ? 2 : 1;
    for (let i = 0; i < burst; i += 1) {
      spawnEnemy(game);
    }
    game.spawnTimer = spawnEvery * randomRange(0.55, 1.15);
  }
}

function updateBullets(game: GameState, dt: number) {
  for (let i = game.bullets.length - 1; i >= 0; i -= 1) {
    const bullet = game.bullets[i];
    bullet.x += bullet.vx * dt;
    bullet.y += bullet.vy * dt;
    bullet.life -= dt;
    if (
      bullet.life <= 0 ||
      bullet.x < -80 ||
      bullet.x > game.width + 80 ||
      bullet.y < -80 ||
      bullet.y > game.height + 80
    ) {
      game.bullets.splice(i, 1);
    }
  }
}

function updateEnemies(game: GameState, dt: number) {
  const player = game.player;
  for (const enemy of game.enemies) {
    enemy.age += dt;
    enemy.angle += enemy.turn * dt;
    const toPlayer = normalize(player.x - enemy.x, player.y - enemy.y);
    const dist = length(player.x - enemy.x, player.y - enemy.y);
    let desiredX = toPlayer.x * enemy.speed;
    let desiredY = toPlayer.y * enemy.speed;

    if (enemy.kind === "weaver") {
      const wave = Math.sin(game.time * 4.2 + enemy.id * 1.3);
      desiredX += -toPlayer.y * enemy.speed * 0.75 * wave;
      desiredY += toPlayer.x * enemy.speed * 0.75 * wave;
    } else if (enemy.kind === "splitter") {
      const curl = Math.cos(game.time * 3 + enemy.id);
      desiredX += -toPlayer.y * 48 * curl;
      desiredY += toPlayer.x * 48 * curl;
    } else if (enemy.kind === "brute") {
      desiredX *= 0.78;
      desiredY *= 0.78;
    } else if (enemy.kind === "turret") {
      const ideal = 320;
      if (dist < ideal * 0.72) {
        desiredX = -toPlayer.x * enemy.speed * 1.15;
        desiredY = -toPlayer.y * enemy.speed * 1.15;
      } else if (dist > ideal) {
        desiredX = toPlayer.x * enemy.speed;
        desiredY = toPlayer.y * enemy.speed;
      } else {
        const orbit = Math.sin(game.time * 1.8 + enemy.id) > 0 ? 1 : -1;
        desiredX = -toPlayer.y * enemy.speed * orbit;
        desiredY = toPlayer.x * enemy.speed * orbit;
      }
      enemy.cooldown -= dt;
      if (enemy.cooldown <= 0 && dist < 780) {
        fireEnemyShot(game, enemy, toPlayer);
        enemy.cooldown = randomRange(1.05, 1.75) * Math.max(0.68, 1 - game.wave * 0.025);
      }
    } else if (enemy.kind === "shard") {
      desiredX += -toPlayer.y * Math.sin(game.time * 7 + enemy.id) * 28;
      desiredY += toPlayer.x * Math.sin(game.time * 7 + enemy.id) * 28;
    }

    const blend = clamp(dt * (enemy.kind === "shard" ? 4.8 : 3.1), 0, 1);
    enemy.vx += (desiredX - enemy.vx) * blend;
    enemy.vy += (desiredY - enemy.vy) * blend;
    enemy.x += enemy.vx * dt;
    enemy.y += enemy.vy * dt;
    enemy.x = clamp(enemy.x, -120, game.width + 120);
    enemy.y = clamp(enemy.y, -120, game.height + 120);
  }

  // A light separation pass keeps the neon crowd readable without turning it into a physics sim.
  const limit = Math.min(game.enemies.length, 80);
  for (let i = 0; i < limit; i += 1) {
    for (let j = i + 1; j < limit; j += 1) {
      const a = game.enemies[i];
      const b = game.enemies[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const minDist = (a.radius + b.radius) * 0.74;
      const distSq = dx * dx + dy * dy;
      if (distSq > 0.01 && distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        const push = (minDist - dist) * 0.22;
        const nx = dx / dist;
        const ny = dy / dist;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
      }
    }
  }
}

function fireEnemyShot(game: GameState, enemy: Enemy, toPlayer: Vec) {
  const speed = 235 + game.wave * 8;
  game.enemyShots.push({
    x: enemy.x + toPlayer.x * enemy.radius,
    y: enemy.y + toPlayer.y * enemy.radius,
    vx: toPlayer.x * speed,
    vy: toPlayer.y * speed,
    life: 3.8,
    radius: 6,
    hue: 6,
  });
  spawnExplosion(game, enemy.x, enemy.y, enemy.hue, 8, 90);
  game.audio?.playEnemyShot();
}

function updateEnemyShots(game: GameState, dt: number) {
  for (let i = game.enemyShots.length - 1; i >= 0; i -= 1) {
    const shot = game.enemyShots[i];
    shot.x += shot.vx * dt;
    shot.y += shot.vy * dt;
    shot.life -= dt;
    if (shot.life <= 0 || shot.x < -60 || shot.x > game.width + 60 || shot.y < -60 || shot.y > game.height + 60) {
      game.enemyShots.splice(i, 1);
    }
  }
}

function updateOrbs(game: GameState, dt: number) {
  const player = game.player;
  for (let i = game.orbs.length - 1; i >= 0; i -= 1) {
    const orb = game.orbs[i];
    const dx = player.x - orb.x;
    const dy = player.y - orb.y;
    const dist = length(dx, dy);
    if (dist < 210) {
      const pull = (1 - dist / 210) * 620;
      orb.vx += (dx / Math.max(dist, 1)) * pull * dt;
      orb.vy += (dy / Math.max(dist, 1)) * pull * dt;
    }
    orb.vx *= Math.pow(0.02, dt);
    orb.vy *= Math.pow(0.02, dt);
    orb.x += orb.vx * dt;
    orb.y += orb.vy * dt;
    orb.life -= dt;

    if (dist < player.radius + orb.radius + 8) {
      addScore(game, orb.value * game.multiplier);
      game.audio?.playPickup(game.multiplier);
      game.multiplierTimer = clamp(game.multiplierTimer + 0.32, 0, 7);
      game.comboProgress += 0.45;
      if (game.comboProgress >= 5) {
        game.comboProgress = 0;
        game.multiplier = Math.min(32, game.multiplier + 1);
        addText(game, player.x, player.y - 35, `x${game.multiplier}`, 184, 22);
      }
      spawnExplosion(game, orb.x, orb.y, orb.hue, 5, 88);
      game.orbs.splice(i, 1);
    } else if (orb.life <= 0) {
      game.orbs.splice(i, 1);
    }
  }
}

function resolveCollisions(game: GameState) {
  for (let bi = game.bullets.length - 1; bi >= 0; bi -= 1) {
    const bullet = game.bullets[bi];
    for (let ei = game.enemies.length - 1; ei >= 0; ei -= 1) {
      const enemy = game.enemies[ei];
      const hitRadius = bullet.radius + enemy.radius;
      const dx = bullet.x - enemy.x;
      const dy = bullet.y - enemy.y;
      if (dx * dx + dy * dy <= hitRadius * hitRadius) {
        enemy.hp -= bullet.damage;
        spawnExplosion(game, bullet.x, bullet.y, enemy.hue, 5, 105);
        game.bullets.splice(bi, 1);
        if (enemy.hp <= 0) {
          killEnemy(game, enemy, ei);
        } else {
          enemy.vx -= dx * 2.2;
          enemy.vy -= dy * 2.2;
        }
        break;
      }
    }
  }

  if (game.player.invulnerable > 0 || game.screen !== "playing") {
    return;
  }

  const player = game.player;
  for (let i = game.enemies.length - 1; i >= 0; i -= 1) {
    const enemy = game.enemies[i];
    const hitRadius = player.radius + enemy.radius * 0.8;
    const dx = player.x - enemy.x;
    const dy = player.y - enemy.y;
    if (dx * dx + dy * dy <= hitRadius * hitRadius) {
      spawnExplosion(game, enemy.x, enemy.y, enemy.hue, 26, 360);
      game.enemies.splice(i, 1);
      damagePlayer(game, enemy.x, enemy.y);
      return;
    }
  }

  for (let i = game.enemyShots.length - 1; i >= 0; i -= 1) {
    const shot = game.enemyShots[i];
    const hitRadius = player.radius + shot.radius;
    const dx = player.x - shot.x;
    const dy = player.y - shot.y;
    if (dx * dx + dy * dy <= hitRadius * hitRadius) {
      game.enemyShots.splice(i, 1);
      damagePlayer(game, shot.x, shot.y);
      return;
    }
  }
}

function killEnemy(game: GameState, enemy: Enemy, index: number) {
  game.enemies.splice(index, 1);
  const score = enemy.value * game.multiplier;
  addScore(game, score);
  game.combo += 1;
  game.comboProgress += 1;
  game.multiplierTimer = 7;
  game.shake = Math.max(game.shake, enemy.kind === "brute" ? 7 : 3.6);
  game.flash = Math.max(game.flash, enemy.kind === "brute" ? 0.26 : 0.12);
  spawnExplosion(game, enemy.x, enemy.y, enemy.hue, enemy.kind === "brute" ? 54 : 30, enemy.kind === "brute" ? 520 : 360);
  game.audio?.playExplosion(enemy.radius, enemy.hue);
  spawnShockwave(game, enemy.x, enemy.y, enemy.radius * 4.6, enemy.hue, 0.52);
  spawnOrbs(game, enemy.x, enemy.y, enemy.hue, Math.ceil(enemy.radius / 7) + (enemy.kind === "brute" ? 4 : 1));

  if (game.comboProgress >= 5) {
    game.comboProgress = 0;
    game.multiplier = Math.min(32, game.multiplier + 1);
    addText(game, enemy.x, enemy.y - 24, `x${game.multiplier}`, 184, 22);
  } else if (enemy.kind === "brute" || enemy.kind === "turret") {
    addText(game, enemy.x, enemy.y - 18, `+${Math.floor(score)}`, enemy.hue, 16);
  }

  if (enemy.kind === "splitter") {
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * TWO_PI + Math.random() * 0.3;
      spawnEnemy(game, "shard", enemy.x + Math.cos(angle) * 22, enemy.y + Math.sin(angle) * 22);
      const shard = game.enemies[game.enemies.length - 1];
      shard.vx = Math.cos(angle) * 190;
      shard.vy = Math.sin(angle) * 190;
    }
  }
}

function damagePlayer(game: GameState, x: number, y: number) {
  game.lives -= 1;
  game.multiplier = 1;
  game.multiplierTimer = 0;
  game.combo = 0;
  game.comboProgress = 0;
  game.flash = 1;
  game.shake = 18;
  game.enemyShots = [];
  game.audio?.playDamage();
  spawnExplosion(game, game.player.x, game.player.y, 184, 100, 620);
  spawnShockwave(game, game.player.x, game.player.y, 280, 184, 0.72);
  addText(game, game.player.x, game.player.y - 52, game.lives > 0 ? "SHIELD BREAK" : "CORE OFFLINE", 8, 24);

  for (let i = game.enemies.length - 1; i >= 0; i -= 1) {
    const enemy = game.enemies[i];
    if (length(enemy.x - x, enemy.y - y) < 185) {
      spawnExplosion(game, enemy.x, enemy.y, enemy.hue, 20, 330);
      game.enemies.splice(i, 1);
    }
  }

  if (game.lives <= 0) {
    game.screen = "gameover";
    game.player.invulnerable = 999;
    saveHighScore(game.highScore);
    return;
  }

  game.player.x = game.width / 2;
  game.player.y = game.height / 2;
  game.player.vx = 0;
  game.player.vy = 0;
  game.player.invulnerable = 2.15;
}

function updateEffects(game: GameState, dt: number) {
  for (let i = game.particles.length - 1; i >= 0; i -= 1) {
    const particle = game.particles[i];
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vx *= Math.pow(0.07, dt);
    particle.vy *= Math.pow(0.07, dt);
    particle.life -= dt;
    if (particle.life <= 0) {
      game.particles.splice(i, 1);
    }
  }

  for (let i = game.shockwaves.length - 1; i >= 0; i -= 1) {
    const wave = game.shockwaves[i];
    wave.life -= dt;
    const t = 1 - wave.life / wave.maxLife;
    wave.radius = wave.maxRadius * easeOutCubic(clamp(t, 0, 1));
    if (wave.life <= 0) {
      game.shockwaves.splice(i, 1);
    }
  }

  for (let i = game.texts.length - 1; i >= 0; i -= 1) {
    const text = game.texts[i];
    text.y += text.vy * dt;
    text.life -= dt;
    if (text.life <= 0) {
      game.texts.splice(i, 1);
    }
  }
}

function updateMultiplier(game: GameState, dt: number) {
  if (game.multiplierTimer > 0) {
    game.multiplierTimer -= dt;
    return;
  }
  if (game.multiplier > 1) {
    game.multiplier -= 1;
    game.multiplierTimer = 2.4;
    game.comboProgress = 0;
    addText(game, game.player.x, game.player.y - 42, `x${game.multiplier}`, 8, 18);
  }
}

function easeOutCubic(t: number) {
  return 1 - Math.pow(1 - t, 3);
}

function drawGame(ctx: CanvasRenderingContext2D, game: GameState) {
  const { width, height, dpr } = game;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawBackground(ctx, game);

  ctx.save();
  if (game.shake > 0) {
    const intensity = game.shake;
    ctx.translate(randomRange(-intensity, intensity), randomRange(-intensity, intensity));
  }

  ctx.globalCompositeOperation = "lighter";
  drawShockwaves(ctx, game);
  drawOrbs(ctx, game);
  drawBullets(ctx, game);
  drawEnemyShots(ctx, game);
  drawEnemies(ctx, game);
  drawPlayer(ctx, game);
  drawParticles(ctx, game);
  drawFloatingTexts(ctx, game);
  drawTouchSticks(ctx, game);
  ctx.restore();

  if (game.flash > 0) {
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = `rgba(66, 235, 255, ${game.flash * 0.12})`;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = `rgba(255, 27, 89, ${game.flash * 0.08})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  if (game.screen === "paused") {
    ctx.save();
    ctx.fillStyle = "rgba(2, 5, 16, 0.46)";
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}

function drawBackground(ctx: CanvasRenderingContext2D, game: GameState) {
  const { width, height, time } = game;
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "rgba(2, 5, 17, 0.36)";
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(game.player.x, game.player.y, 20, game.player.x, game.player.y, Math.max(width, height) * 0.78);
  glow.addColorStop(0, "rgba(40, 255, 244, 0.13)");
  glow.addColorStop(0.38, "rgba(108, 36, 255, 0.08)");
  glow.addColorStop(1, "rgba(2, 5, 17, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  for (const star of game.stars) {
    const driftX = ((time * 10 * star.depth + star.x) % (width + 60)) - 30;
    const pulse = 0.35 + Math.sin(time * 2 + star.x) * 0.15;
    ctx.fillStyle = `hsla(${star.hue}, 100%, 70%, ${pulse})`;
    ctx.fillRect(driftX, star.y, star.depth * 1.8, star.depth * 1.8);
  }

  const grid = 46;
  const offset = (time * 22) % grid;
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(45, 225, 255, 0.12)";
  ctx.beginPath();
  for (let x = -grid + offset; x < width + grid; x += grid) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = -grid + offset; y < height + grid; y += grid) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  ctx.strokeStyle = "rgba(176, 70, 255, 0.08)";
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, width - 32, height - 32);
}

function drawPlayer(ctx: CanvasRenderingContext2D, game: GameState) {
  const player = game.player;
  const blink = player.invulnerable > 0 && Math.sin(game.time * 24) > 0.25;
  if (blink && game.screen === "playing") {
    return;
  }

  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(player.angle);
  ctx.shadowBlur = 28;
  ctx.shadowColor = "rgba(54, 245, 255, 0.95)";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "hsl(184, 100%, 64%)";
  ctx.fillStyle = "rgba(18, 250, 255, 0.12)";
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(-12, -13);
  ctx.lineTo(-6, 0);
  ctx.lineTo(-12, 13);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 14;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(8, 0);
  ctx.lineTo(-6, -6);
  ctx.moveTo(8, 0);
  ctx.lineTo(-6, 6);
  ctx.stroke();
  ctx.restore();

  if (player.invulnerable > 0) {
    ctx.save();
    ctx.shadowBlur = 24;
    ctx.shadowColor = "rgba(255, 255, 255, 0.8)";
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.3 + Math.sin(game.time * 18) * 0.16})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(player.x, player.y, 28 + Math.sin(game.time * 8) * 3, 0, TWO_PI);
    ctx.stroke();
    ctx.restore();
  }
}

function drawBullets(ctx: CanvasRenderingContext2D, game: GameState) {
  ctx.save();
  ctx.lineCap = "round";
  for (const bullet of game.bullets) {
    const speed = length(bullet.vx, bullet.vy);
    const nx = bullet.vx / speed;
    const ny = bullet.vy / speed;
    ctx.shadowBlur = 20;
    ctx.shadowColor = `hsla(${bullet.hue}, 100%, 68%, 0.95)`;
    ctx.strokeStyle = `hsla(${bullet.hue}, 100%, 66%, 0.92)`;
    ctx.lineWidth = bullet.radius;
    ctx.beginPath();
    ctx.moveTo(bullet.x - nx * 18, bullet.y - ny * 18);
    ctx.lineTo(bullet.x + nx * 8, bullet.y + ny * 8);
    ctx.stroke();
  }
  ctx.restore();
}

function drawEnemyShots(ctx: CanvasRenderingContext2D, game: GameState) {
  ctx.save();
  ctx.lineCap = "round";
  for (const shot of game.enemyShots) {
    const speed = Math.max(1, length(shot.vx, shot.vy));
    const nx = shot.vx / speed;
    const ny = shot.vy / speed;
    ctx.shadowBlur = 22;
    ctx.shadowColor = "rgba(255, 36, 62, 0.95)";
    ctx.strokeStyle = `hsla(${shot.hue}, 100%, 62%, 0.9)`;
    ctx.lineWidth = shot.radius;
    ctx.beginPath();
    ctx.moveTo(shot.x - nx * 15, shot.y - ny * 15);
    ctx.lineTo(shot.x + nx * 5, shot.y + ny * 5);
    ctx.stroke();
  }
  ctx.restore();
}

function drawEnemies(ctx: CanvasRenderingContext2D, game: GameState) {
  for (const enemy of game.enemies) {
    ctx.save();
    ctx.translate(enemy.x, enemy.y);
    ctx.rotate(enemy.angle);
    ctx.shadowBlur = 24;
    ctx.shadowColor = `hsla(${enemy.hue}, 100%, 60%, 0.98)`;
    ctx.strokeStyle = `hsla(${enemy.hue}, 100%, 62%, 0.92)`;
    ctx.fillStyle = `hsla(${enemy.hue}, 100%, 52%, 0.13)`;
    ctx.lineWidth = enemy.kind === "brute" ? 3.2 : 2.4;

    if (enemy.kind === "hunter" || enemy.kind === "shard") {
      drawPolygon(ctx, enemy.radius, 3, enemy.kind === "shard" ? Math.PI / 3 : -Math.PI / 2);
    } else if (enemy.kind === "weaver") {
      drawPolygon(ctx, enemy.radius, 4, Math.PI / 4);
      ctx.rotate(Math.PI / 4);
      ctx.globalAlpha = 0.45;
      drawPolygon(ctx, enemy.radius * 0.58, 4, Math.PI / 4);
    } else if (enemy.kind === "brute") {
      drawPolygon(ctx, enemy.radius, 4, Math.PI / 4);
      ctx.strokeRect(-enemy.radius * 0.42, -enemy.radius * 0.42, enemy.radius * 0.84, enemy.radius * 0.84);
    } else if (enemy.kind === "splitter") {
      drawPolygon(ctx, enemy.radius, 6, Math.PI / 6);
      ctx.globalAlpha = 0.5;
      drawPolygon(ctx, enemy.radius * 0.55, 3, -Math.PI / 2);
    } else if (enemy.kind === "turret") {
      drawPolygon(ctx, enemy.radius, 5, -Math.PI / 2);
      ctx.beginPath();
      ctx.arc(0, 0, enemy.radius * 0.55, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(enemy.radius * 1.08, 0);
      ctx.stroke();
    }
    ctx.restore();

    if (enemy.hp < enemy.maxHp && enemy.maxHp > 2) {
      const width = enemy.radius * 1.8;
      ctx.save();
      ctx.shadowBlur = 12;
      ctx.shadowColor = `hsla(${enemy.hue}, 100%, 65%, 0.8)`;
      ctx.strokeStyle = `hsla(${enemy.hue}, 100%, 62%, 0.7)`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(enemy.x - width / 2, enemy.y - enemy.radius - 10);
      ctx.lineTo(enemy.x - width / 2 + width * (enemy.hp / enemy.maxHp), enemy.y - enemy.radius - 10);
      ctx.stroke();
      ctx.restore();
    }
  }
}

function drawPolygon(ctx: CanvasRenderingContext2D, radius: number, sides: number, rotation: number) {
  ctx.beginPath();
  for (let i = 0; i < sides; i += 1) {
    const angle = rotation + (i / sides) * TWO_PI;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawParticles(ctx: CanvasRenderingContext2D, game: GameState) {
  ctx.save();
  ctx.lineCap = "round";
  for (const particle of game.particles) {
    const alpha = clamp(particle.life / particle.maxLife, 0, 1);
    ctx.shadowBlur = 18;
    ctx.shadowColor = `hsla(${particle.hue}, 100%, 65%, ${alpha})`;
    ctx.strokeStyle = `hsla(${particle.hue}, 100%, 65%, ${alpha})`;
    ctx.fillStyle = `hsla(${particle.hue}, 100%, 65%, ${alpha})`;
    if (particle.kind === "spark") {
      ctx.lineWidth = Math.max(1, particle.radius * alpha);
      ctx.beginPath();
      ctx.moveTo(particle.x, particle.y);
      ctx.lineTo(particle.x - particle.vx * 0.035, particle.y - particle.vy * 0.035);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.radius * alpha, 0, TWO_PI);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawOrbs(ctx: CanvasRenderingContext2D, game: GameState) {
  for (const orb of game.orbs) {
    const pulse = 0.74 + Math.sin(game.time * 8 + orb.x) * 0.22;
    ctx.save();
    ctx.translate(orb.x, orb.y);
    ctx.rotate(game.time * 2 + orb.x);
    ctx.shadowBlur = 22;
    ctx.shadowColor = `hsla(${orb.hue}, 100%, 62%, 0.95)`;
    ctx.strokeStyle = `hsla(${orb.hue}, 100%, 70%, ${pulse})`;
    ctx.fillStyle = `hsla(${orb.hue}, 100%, 58%, 0.2)`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -orb.radius);
    ctx.lineTo(orb.radius, 0);
    ctx.lineTo(0, orb.radius);
    ctx.lineTo(-orb.radius, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

function drawShockwaves(ctx: CanvasRenderingContext2D, game: GameState) {
  for (const wave of game.shockwaves) {
    const alpha = clamp(wave.life / wave.maxLife, 0, 1);
    ctx.save();
    ctx.shadowBlur = 24;
    ctx.shadowColor = `hsla(${wave.hue}, 100%, 62%, ${alpha})`;
    ctx.strokeStyle = `hsla(${wave.hue}, 100%, 62%, ${alpha * 0.8})`;
    ctx.lineWidth = 2 + alpha * 5;
    ctx.beginPath();
    ctx.arc(wave.x, wave.y, wave.radius, 0, TWO_PI);
    ctx.stroke();
    ctx.restore();
  }
}

function drawFloatingTexts(ctx: CanvasRenderingContext2D, game: GameState) {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "700 18px Orbitron, Rajdhani, system-ui, sans-serif";
  for (const item of game.texts) {
    const alpha = clamp(item.life / item.maxLife, 0, 1);
    ctx.font = `800 ${item.size}px Orbitron, Rajdhani, system-ui, sans-serif`;
    ctx.shadowBlur = 18;
    ctx.shadowColor = `hsla(${item.hue}, 100%, 62%, ${alpha})`;
    ctx.fillStyle = `hsla(${item.hue}, 100%, 68%, ${alpha})`;
    ctx.fillText(item.text, item.x, item.y);
  }
  ctx.restore();
}

function drawTouchSticks(ctx: CanvasRenderingContext2D, game: GameState) {
  if (!game.input.moveStick && !game.input.aimStick) {
    return;
  }
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  drawStick(ctx, game.input.moveStick, 184);
  drawStick(ctx, game.input.aimStick, 314);
  ctx.restore();
}

function drawStick(ctx: CanvasRenderingContext2D, stick: Stick | null, hue: number) {
  if (!stick) {
    return;
  }
  ctx.shadowBlur = 20;
  ctx.shadowColor = `hsla(${hue}, 100%, 62%, 0.75)`;
  ctx.strokeStyle = `hsla(${hue}, 100%, 65%, 0.55)`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(stick.origin.x, stick.origin.y, 54, 0, TWO_PI);
  ctx.stroke();
  ctx.fillStyle = `hsla(${hue}, 100%, 62%, 0.22)`;
  ctx.beginPath();
  ctx.arc(stick.current.x, stick.current.y, 20, 0, TWO_PI);
  ctx.fill();
  ctx.stroke();
}

function updateStick(stick: Stick, point: Vec) {
  const dx = point.x - stick.origin.x;
  const dy = point.y - stick.origin.y;
  const dist = Math.max(1, length(dx, dy));
  const max = 54;
  const mag = Math.min(1, dist / max);
  const nx = dx / dist;
  const ny = dy / dist;
  stick.current = {
    x: stick.origin.x + nx * max * mag,
    y: stick.origin.y + ny * max * mag,
  };
  stick.value = { x: nx * mag, y: ny * mag };
}

function getCanvasPoint(event: PointerEvent, canvas: HTMLCanvasElement, game: GameState): Vec {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * game.width,
    y: ((event.clientY - rect.top) / rect.height) * game.height,
  };
}

function formatScore(score: number) {
  return new Intl.NumberFormat("en-US").format(Math.floor(score));
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameRef = useRef<GameState | null>(null);
  const screenRef = useRef<Screen>("intro");
  const rafRef = useRef<number | null>(null);
  const audioRef = useRef<NeonAudioEngine | null>(null);
  const soundMutedRef = useRef(false);
  const [screen, setScreen] = useState<Screen>("intro");
  const [hud, setHud] = useState<HudState>(emptyHud);
  const [soundMuted, setSoundMuted] = useState(false);
  const [audioStarted, setAudioStarted] = useState(false);

  const getAudioEngine = useCallback(() => {
    if (!audioRef.current) {
      audioRef.current = new NeonAudioEngine();
    }
    return audioRef.current;
  }, []);

  const setGameScreen = useCallback((next: Screen) => {
    const game = gameRef.current;
    if (game) {
      game.screen = next;
    }
    screenRef.current = next;
    setScreen(next);
  }, []);

  const startRun = useCallback(() => {
    const game = gameRef.current;
    if (!game) {
      return;
    }
    const audio = getAudioEngine();
    game.audio = audio;
    audio.setMuted(soundMutedRef.current);
    resetRun(game);
    if (!soundMutedRef.current) {
      void audio.start().then(() => {
        setAudioStarted(audio.isStarted());
        audio.playWave(1);
      });
    }
    setHud(getHud(game));
    setGameScreen("playing");
  }, [getAudioEngine, setGameScreen]);

  const togglePause = useCallback(() => {
    const current = screenRef.current;
    if (current === "playing") {
      setGameScreen("paused");
    } else if (current === "paused") {
      const game = gameRef.current;
      if (game) {
        game.lastTime = performance.now();
      }
      setGameScreen("playing");
    }
  }, [setGameScreen]);

  const toggleSound = useCallback(() => {
    const audio = getAudioEngine();
    const nextMuted = !soundMutedRef.current;
    soundMutedRef.current = nextMuted;
    setSoundMuted(nextMuted);
    audio.setMuted(nextMuted);
    const game = gameRef.current;
    if (game) {
      game.audio = audio;
    }
    if (!nextMuted) {
      void audio.start().then(() => {
        setAudioStarted(audio.isStarted());
        audio.playWave(game?.wave ?? 1);
      });
    }
  }, [getAudioEngine]);

  useEffect(() => {
    return () => {
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) {
      return;
    }

    const game = createGame();
    gameRef.current = game;
    resizeGame(game, canvas);
    setHud(getHud(game));

    const handleResize = () => {
      resizeGame(game, canvas);
      drawGame(ctx, game);
      setHud(getHud(game));
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) {
        event.preventDefault();
      }
      if (!event.repeat && (event.code === "KeyP" || event.code === "Escape")) {
        togglePause();
        return;
      }
      if (!event.repeat && event.code === "Enter" && screenRef.current === "paused") {
        togglePause();
        return;
      }
      if (!event.repeat && event.code === "Enter" && screenRef.current !== "playing") {
        startRun();
        return;
      }
      game.input.keys.add(event.code);
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      game.input.keys.delete(event.code);
    };

    const handlePointerDown = (event: PointerEvent) => {
      const point = getCanvasPoint(event, canvas, game);
      const isTouchLike = event.pointerType === "touch" || event.pointerType === "pen";
      game.input.pointer = { x: point.x, y: point.y, down: !isTouchLike, active: !isTouchLike };
      if (isTouchLike) {
        event.preventDefault();
        const stick: Stick = {
          id: event.pointerId,
          origin: point,
          current: point,
          value: { x: 0, y: 0 },
        };
        if (point.x < game.width * 0.5 && !game.input.moveStick) {
          game.input.moveStick = stick;
        } else if (!game.input.aimStick) {
          game.input.aimStick = stick;
        }
      }
      canvas.setPointerCapture(event.pointerId);
    };

    const handlePointerMove = (event: PointerEvent) => {
      const point = getCanvasPoint(event, canvas, game);
      if (event.pointerType === "mouse") {
        game.input.pointer.x = point.x;
        game.input.pointer.y = point.y;
        game.input.pointer.active = true;
        game.input.pointer.down = (event.buttons & 1) === 1;
      }
      if (game.input.moveStick?.id === event.pointerId) {
        event.preventDefault();
        updateStick(game.input.moveStick, point);
      }
      if (game.input.aimStick?.id === event.pointerId) {
        event.preventDefault();
        updateStick(game.input.aimStick, point);
      }
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (event.pointerType === "mouse") {
        game.input.pointer.down = false;
      }
      if (game.input.moveStick?.id === event.pointerId) {
        game.input.moveStick = null;
      }
      if (game.input.aimStick?.id === event.pointerId) {
        game.input.aimStick = null;
      }
      try {
        canvas.releasePointerCapture(event.pointerId);
      } catch {
        // The pointer can already be released if the browser cancels the gesture.
      }
    };

    const preventContextMenu = (event: MouseEvent) => event.preventDefault();

    const loop = (now: number) => {
      const rawDt = game.lastTime ? (now - game.lastTime) / 1000 : 1 / 60;
      const dt = clamp(rawDt, 0, 0.033);
      game.lastTime = now;

      if (game.screen === "playing") {
        updateGame(game, dt);
      } else {
        updateAttract(game, dt);
      }

      if (game.screen !== screenRef.current) {
        screenRef.current = game.screen;
        setScreen(game.screen);
      }

      game.hudTimer -= dt;
      if (game.hudTimer <= 0) {
        setHud(getHud(game));
        game.hudTimer = 0.08;
      }

      drawGame(ctx, game);
      rafRef.current = requestAnimationFrame(loop);
    };

    window.addEventListener("resize", handleResize);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    canvas.addEventListener("pointerdown", handlePointerDown, { passive: false });
    canvas.addEventListener("pointermove", handlePointerMove, { passive: false });
    canvas.addEventListener("pointerup", handlePointerUp);
    canvas.addEventListener("pointercancel", handlePointerUp);
    canvas.addEventListener("contextmenu", preventContextMenu);
    rafRef.current = requestAnimationFrame(loop);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", handlePointerUp);
      canvas.removeEventListener("pointercancel", handlePointerUp);
      canvas.removeEventListener("contextmenu", preventContextMenu);
      gameRef.current = null;
    };
  }, [startRun, togglePause]);

  const multiplierPercent = clamp(hud.multiplierTimer / 7, 0, 1) * 100;
  const canPause = screen === "playing" || screen === "paused";

  return (
    <main className="game-shell relative w-screen overflow-hidden bg-[#020511] font-sans text-cyan-50">
      <canvas
        ref={canvasRef}
        aria-label="Willdan Vector twin-stick shooter game canvas"
        className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
      />
      <div className="scanlines pointer-events-none absolute inset-0" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(67,56,202,0.16),transparent_42%),linear-gradient(90deg,rgba(34,211,238,0.08),transparent_20%,transparent_80%,rgba(217,70,239,0.08))]" />

      {screen === "playing" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+4.25rem)] z-10 flex justify-between px-5 sm:hidden">
          <div className="mobile-pad-guide">Move</div>
          <div className="mobile-pad-guide">Aim / Fire</div>
        </div>
      )}

      <header className="pointer-events-none absolute left-0 right-0 top-0 px-3 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] sm:px-6 sm:py-5">
        <div className="flex items-start justify-between gap-2 sm:gap-4">
          <div>
            <div className="hud-label text-[0.56rem] tracking-[0.28em] text-cyan-200/80 sm:text-[0.68rem] sm:tracking-[0.46em]">WILLDAN VECTOR</div>
            <div className="hud-number mt-1 text-2xl font-black leading-none text-white sm:text-6xl">
              {formatScore(hud.score)}
            </div>
            <div className="mt-0.5 text-[0.52rem] font-semibold uppercase tracking-[0.14em] text-cyan-100/60 sm:mt-2 sm:text-xs sm:tracking-[0.22em]">
              High {formatScore(hud.highScore)}
            </div>
          </div>

          <div className="min-w-20 text-right sm:min-w-44">
            <div className="hud-label text-[0.52rem] tracking-[0.22em] text-fuchsia-100/80 sm:text-[0.68rem] sm:tracking-[0.28em]">Multiplier</div>
            <div className="hud-number text-xl font-black text-fuchsia-100 sm:text-5xl">x{hud.multiplier}</div>
            <div className="ml-auto mt-1.5 h-1 w-20 overflow-hidden bg-white/10 sm:mt-2 sm:h-1.5 sm:w-40">
              <div
                className="h-full bg-gradient-to-r from-cyan-300 via-fuchsia-300 to-rose-400 shadow-[0_0_18px_rgba(34,211,238,0.9)]"
                style={{ width: `${multiplierPercent}%` }}
              />
            </div>
          </div>
        </div>
      </header>

      <div className="pointer-events-auto absolute left-1/2 top-[calc(env(safe-area-inset-top)+3.75rem)] z-20 flex -translate-x-1/2 items-center gap-1.5 sm:top-4 sm:gap-2">
        {canPause && (
          <button
            type="button"
            onClick={togglePause}
            className="hud-action min-h-9 px-3 py-1.5 text-[0.52rem] font-black uppercase tracking-[0.15em] text-cyan-50 sm:min-h-10 sm:px-5 sm:py-2 sm:text-[0.65rem] sm:tracking-[0.24em]"
            aria-pressed={screen === "paused"}
          >
            {screen === "paused" ? "Resume" : "Pause"}
          </button>
        )}
        <button
          type="button"
          onClick={toggleSound}
          className="hud-action min-h-9 px-3 py-1.5 text-[0.52rem] font-black uppercase tracking-[0.15em] text-cyan-50 sm:min-h-10 sm:px-5 sm:py-2 sm:text-[0.65rem] sm:tracking-[0.24em]"
          aria-pressed={!soundMuted}
        >
          {soundMuted ? "Audio off" : audioStarted ? "Audio on" : "Audio"}
        </button>
      </div>

      <div className="pointer-events-none absolute bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] left-3 right-3 flex flex-col-reverse items-stretch gap-1.5 text-[0.56rem] font-bold uppercase tracking-[0.12em] text-cyan-100/65 sm:bottom-6 sm:left-6 sm:right-6 sm:flex-row sm:items-end sm:justify-between sm:gap-4 sm:text-xs sm:tracking-[0.2em]">
        <div className="text-center text-[0.52rem] leading-relaxed tracking-[0.12em] text-cyan-100/50 sm:hidden">
          Touch left side to move. Touch right side to aim and fire.
        </div>
        <div className="hidden max-w-xl leading-relaxed sm:block">
          Move with WASD, arrows, left stick, or left touch pad. Aim and fire with mouse, IJKL, arrows, right stick, or right touch pad.
        </div>
        <div className="ml-auto flex items-center justify-end gap-2 text-right sm:gap-4">
          <span>Wave {hud.wave}</span>
          <span>{hud.enemies} hostiles</span>
          <span className="flex items-center gap-1 sm:gap-1.5" aria-label={`${hud.lives} lives remaining`}>
            {Array.from({ length: 3 }).map((_, index) => (
              <span key={index} className={`life-triangle ${index < hud.lives ? "opacity-100" : "opacity-20"}`} />
            ))}
          </span>
        </div>
      </div>

      {screen === "intro" && (
        <div className="pointer-events-auto absolute inset-0 flex items-center justify-center px-4 text-center sm:px-6">
          <section className="max-w-4xl">
            <p className="hud-label mb-3 text-[0.52rem] tracking-[0.22em] text-cyan-200/80 sm:mb-4 sm:text-[0.68rem] sm:tracking-[0.28em]">Arcade survival prototype</p>
            <h1 className="title-glow text-4xl font-black uppercase leading-[0.9] tracking-[-0.06em] text-white sm:text-8xl lg:text-9xl">
              Willdan Vector
            </h1>

            <p className="mx-auto mt-5 max-w-xs text-[0.52rem] font-bold uppercase leading-5 tracking-[0.14em] text-cyan-100/50 sm:hidden">
              Mobile: left side moves, right side aims and fires.
            </p>
            <div className="mt-6 flex flex-col items-center justify-center gap-2.5 sm:mt-8 sm:flex-row sm:gap-3">
              <button
                type="button"
                onClick={startRun}
                className="neon-button min-w-44 px-6 py-3 text-xs font-black uppercase tracking-[0.22em] text-[#02101a] sm:min-w-52 sm:px-8 sm:py-4 sm:text-sm sm:tracking-[0.28em]"
              >
                Start Run
              </button>
              <span className="text-[0.52rem] font-bold uppercase tracking-[0.18em] text-cyan-100/50 sm:text-xs sm:tracking-[0.24em] sm:text-cyan-100/55">Tap or press Enter</span>
            </div>
          </section>
        </div>
      )}

      {screen === "paused" && (
        <div className="pointer-events-auto absolute inset-0 flex items-center justify-center px-4 text-center sm:px-6">
          <section className="max-w-2xl">
            <p className="hud-label mb-2 text-[0.52rem] tracking-[0.22em] text-fuchsia-100/80 sm:mb-3 sm:text-[0.68rem] sm:tracking-[0.28em]">Simulation paused</p>
            <h2 className="title-glow text-4xl font-black uppercase tracking-[-0.06em] text-white sm:text-7xl">Hold Fire</h2>
            <p className="mt-4 text-[0.52rem] text-cyan-50/65 sm:mt-5 sm:text-base sm:text-cyan-50/70">Tap Resume or press P / Escape.</p>
            <button
              type="button"
              onClick={togglePause}
              className="neon-button mt-5 px-6 py-3 text-xs font-black uppercase tracking-[0.22em] text-[#02101a] sm:mt-7 sm:px-8 sm:py-4 sm:text-sm sm:tracking-[0.28em]"
            >
              Resume
            </button>
          </section>
        </div>
      )}

      {screen === "gameover" && (
        <div className="pointer-events-auto absolute inset-0 flex items-center justify-center px-4 text-center sm:px-6">
          <section className="max-w-3xl">
            <p className="hud-label mb-3 text-[0.52rem] tracking-[0.22em] text-rose-200/85 sm:mb-4 sm:text-[0.68rem] sm:tracking-[0.28em]">Core offline</p>
            <h2 className="title-glow text-4xl font-black uppercase leading-[0.95] tracking-[-0.06em] text-white sm:text-8xl">
              Game Over
            </h2>
            <div className="mt-5 text-cyan-50/75 sm:mt-6">
              <p className="text-xl font-black text-white sm:text-2xl">{formatScore(hud.score)} points</p>
              <p className="mt-1 text-[0.52rem] font-bold uppercase tracking-[0.16em] text-cyan-100/55 sm:text-sm sm:tracking-[0.24em] sm:text-cyan-100/60">
                High score {formatScore(hud.highScore)}
              </p>
            </div>
            <button
              type="button"
              onClick={startRun}
              className="neon-button mt-6 px-6 py-3 text-xs font-black uppercase tracking-[0.22em] text-[#02101a] sm:mt-8 sm:px-8 sm:py-4 sm:text-sm sm:tracking-[0.28em]"
            >
              Restart
            </button>
          </section>
        </div>
      )}
    </main>
  );
}