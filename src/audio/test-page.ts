// Dev audition page for the procedural audio engine (audio-test.html).
import { type AmbientState, type MusicMood, type Region, MUSIC_MOODS, SFX_NAMES, audio } from './audio';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const MOOD_LABEL: Record<MusicMood, string> = {
  title: '타이틀', explore_day: '탐험(낮)', explore_night: '탐험(밤)', village: '마을',
  combat: '전투', boss: '보스', victory: '승리', silence: '침묵',
};
const REGION_LABEL: Record<Region, string> = { meadow: '초원', village: '마을', forest: '숲', bog: '늪', snow: '설원', castle: '성' };

const amb: AmbientState = { dayTime: 0.45, rain: 0, wind: 0.3, region: 'meadow', nearFire: 0, underground: false };
let ambientOn = true;

// ---- meter ----
let analyser: AnalyserNode | null = null;
let buf: Float32Array<ArrayBuffer> | null = null;
let maxPeak = 0;
let lastPeak = 0;
function sampleMeter(): void {
  const out = audio.output;
  const ctx = audio.context;
  if (!analyser && out && ctx) {
    analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    out.connect(analyser);
    buf = new Float32Array(analyser.fftSize);
  }
  if (analyser && buf) {
    analyser.getFloatTimeDomainData(buf);
    let p = 0;
    for (let i = 0; i < buf.length; i++) {
      const a = Math.abs(buf[i]!);
      if (a > p) p = a;
    }
    lastPeak = p;
    if (p > maxPeak) maxPeak = p;
  }
}
setInterval(() => {
  sampleMeter();
  $('meterFill').style.width = `${Math.min(100, lastPeak * 100)}%`;
  const s = audio.stats();
  $('stats').textContent = `${s.state} · 음악 ${audio.mood} · 목소리 sfx ${s.sfx} / music ${s.music} / amb ${s.ambient} · peak ${lastPeak.toFixed(2)}`;
}, 30);

let last = performance.now();
setInterval(() => {
  const now = performance.now();
  const dt = (now - last) / 1000;
  last = now;
  if (ambientOn) audio.updateAmbient(amb, dt);
  else audio.updateAmbient({ ...amb, rain: 0, wind: 0, nearFire: 0, region: 'castle', dayTime: 0.5 }, dt);
}, 50);

// ---- unlock ----
$('unlock').addEventListener('click', () => {
  void audio.unlock().then(() => {
    $('unlock').textContent = audio.unlocked ? '소리 켜짐 ✓' : '소리 켜기 실패 (다시 누르기)';
  });
});
// any interaction also unlocks
window.addEventListener('pointerdown', () => void audio.unlock(), { once: true });

// ---- volumes ----
const vols = audio.getVolumes();
for (const key of ['master', 'music', 'sfx', 'ambient'] as const) {
  const label = document.createElement('label');
  label.textContent = { master: '전체', music: '음악', sfx: '효과음', ambient: '환경음' }[key] + ' ';
  const input = document.createElement('input');
  input.type = 'range';
  input.min = '0';
  input.max = '1';
  input.step = '0.01';
  input.value = String(vols[key]);
  input.addEventListener('input', () => audio.setVolumes({ [key]: Number(input.value) }));
  label.appendChild(input);
  $('volumes').appendChild(label);
}

// ---- moods ----
const moodButtons = new Map<MusicMood, HTMLButtonElement>();
for (const m of MUSIC_MOODS) {
  const b = document.createElement('button');
  b.textContent = MOOD_LABEL[m];
  b.dataset.mood = m;
  b.addEventListener('click', async () => {
    await audio.unlock();
    audio.setMusic(m);
  });
  moodButtons.set(m, b);
  $('moods').appendChild(b);
}
setInterval(() => {
  for (const [m, b] of moodButtons) b.classList.toggle('on', audio.mood === m);
}, 200);

// ---- ambient ----
function slider(name: string, key: 'dayTime' | 'rain' | 'wind' | 'nearFire'): void {
  const label = document.createElement('label');
  label.textContent = name + ' ';
  const input = document.createElement('input');
  input.type = 'range';
  input.min = '0';
  input.max = '1';
  input.step = '0.01';
  input.value = String(amb[key]);
  input.dataset.key = key;
  input.addEventListener('input', () => {
    amb[key] = Number(input.value);
  });
  label.appendChild(input);
  $('ambient').appendChild(label);
}
slider('시각(0=자정,0.5=정오)', 'dayTime');
slider('비', 'rain');
slider('바람', 'wind');
slider('모닥불', 'nearFire');
{
  const label = document.createElement('label');
  label.textContent = '지역 ';
  const sel = document.createElement('select');
  sel.id = 'region';
  for (const r of Object.keys(REGION_LABEL) as Region[]) {
    const o = document.createElement('option');
    o.value = r;
    o.textContent = REGION_LABEL[r];
    sel.appendChild(o);
  }
  sel.addEventListener('change', () => {
    amb.region = sel.value as Region;
  });
  label.appendChild(sel);
  $('ambient').appendChild(label);
  const ul = document.createElement('label');
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.id = 'underground';
  cb.addEventListener('change', () => {
    amb.underground = cb.checked;
  });
  ul.append(cb, ' 지하');
  $('ambient').appendChild(ul);
  const ao = document.createElement('label');
  const cb2 = document.createElement('input');
  cb2.type = 'checkbox';
  cb2.checked = true;
  cb2.addEventListener('change', () => {
    ambientOn = cb2.checked;
  });
  ao.append(cb2, ' 환경음 켜기');
  $('ambient').appendChild(ao);
}

// ---- effects ----
$<HTMLInputElement>('muffle').addEventListener('input', (e) => audio.setMuffle(Number((e.target as HTMLInputElement).value)));
$('duck').addEventListener('click', () => audio.duck(2));
$('spam').addEventListener('click', () => {
  let i = 0;
  const id = setInterval(() => {
    audio.play(SFX_NAMES[i % SFX_NAMES.length]!, { volume: 0.5 });
    if (++i >= 40) clearInterval(id);
  }, 15);
});

// ---- sfx ----
const dist = $<HTMLInputElement>('dist');
const pan = $<HTMLInputElement>('pan');
dist.addEventListener('input', () => {
  $('distV').textContent = dist.value;
});
const GROUPS: readonly [string, number][] = [
  ['전투', 10], ['마법', 6], ['이동', 6], ['아이템·세계', 7], ['성장·UI', 10], ['생물·사람', 11], ['환경', 5],
];
let idx = 0;
for (const [title, count] of GROUPS) {
  const t = document.createElement('div');
  t.className = 'group-title';
  t.textContent = title;
  $('sfx').appendChild(t);
  for (let k = 0; k < count && idx < SFX_NAMES.length; k++, idx++) {
    const name = SFX_NAMES[idx]!;
    const b = document.createElement('button');
    b.textContent = name;
    b.dataset.sfx = name;
    b.addEventListener('click', async () => {
      await audio.unlock();
      audio.play(name, { distance: Number(dist.value), pan: Number(pan.value) });
    });
    $('sfx').appendChild(b);
  }
}

// hooks for automated checks
(window as unknown as Record<string, unknown>).__audioTest = {
  audio,
  amb,
  peak: (): number => maxPeak,
  resetPeak: (): void => {
    maxPeak = 0;
  },
  sample: sampleMeter,
};
