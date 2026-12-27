import { parse, sampleAt, totalDuration } from '@mocode/parser';
import { createViewer } from '@mocode/render';
import { encodeShare, readShareFromHash } from '@mocode/share';
import { sampleMotion, toBVH, toJSON } from '@mocode/export';

const DEFAULT_SOURCE = `mocode exercise "Body-weight squat"
rig humanoid
pose start = standing

step "Descend" 1.6s settle:
  spine: flex 20
  hips: flex 80
  knees: flex 92
  ankles: dorsiflex 12
  ground-lock: feet
  cue "Sit the hips back, keep the chest tall"

step "Drive up" 1.2s drive:
  spine: flex 0
  hips: flex 0
  knees: flex 0
  ankles: dorsiflex 0
  ground-lock: feet

repeat 8
`;

const editor = document.getElementById('editor') as HTMLTextAreaElement;
const panel = document.getElementById('diagnostics') as HTMLDivElement;
const viewport = document.getElementById('viewport') as HTMLDivElement;
const scrub = document.getElementById('scrub') as HTMLInputElement;
const status = document.getElementById('status') as HTMLSpanElement;
const playPause = document.getElementById('playpause') as HTMLButtonElement;
const share = document.getElementById('share') as HTMLButtonElement;

const shared = readShareFromHash(window.location.hash);
editor.value = shared?.ok === true ? shared.source : DEFAULT_SOURCE;

const viewer = createViewer(viewport);

function render(): void {
  const doc = parse(editor.value);
  viewer.setDocument(doc);
  panel.replaceChildren();
  if (doc.diagnostics.length === 0) {
    const line = document.createElement('div');
    line.className = 'clean';
    line.textContent = `no diagnostics · ${doc.steps.length} steps · ${totalDuration(doc).toFixed(1)}s`;
    panel.append(line);
    return;
  }
  for (const d of doc.diagnostics) {
    const line = document.createElement('div');
    line.className = d.severity;
    line.textContent = `${d.line}:${d.column} ${d.severity} [${d.code}] ${d.message}`;
    panel.append(line);
  }
}

viewer.onTime = (time, duration) => {
  scrub.value = String(duration > 0 ? Math.round((time / duration) * 1000) : 0);
  const doc = parse(editor.value);
  const sample = sampleAt(doc, time);
  status.textContent = `${time.toFixed(2)}s / ${duration.toFixed(2)}s · ${sample.stepName}`;
};

editor.addEventListener('input', render);
scrub.addEventListener('input', () => {
  viewer.pause();
  playPause.textContent = 'play';
  viewer.setTime((Number(scrub.value) / 1000) * viewer.duration);
});
playPause.addEventListener('click', () => {
  if (viewer.playing) {
    viewer.pause();
    playPause.textContent = 'play';
  } else {
    viewer.play();
    playPause.textContent = 'pause';
  }
});
share.addEventListener('click', () => {
  const url = `${window.location.origin}${window.location.pathname}#${encodeShare(editor.value)}`;
  window.location.hash = encodeShare(editor.value);
  void navigator.clipboard?.writeText(url);
  share.textContent = 'copied';
  window.setTimeout(() => (share.textContent = 'copy share link'), 1200);
});

function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function slug(): string {
  const title = parse(editor.value).title || 'motion';
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'motion';
}

const characterButton = document.getElementById('character') as HTMLButtonElement;
characterButton.addEventListener('click', () => {
  const next = viewer.character === 'mo' ? 'stick' : 'mo';
  viewer.setCharacter(next);
  characterButton.textContent = next === 'mo' ? 'stick figure' : 'Mr MO';
});

document.getElementById('json')?.addEventListener('click', () => {
  download(`${slug()}.json`, toJSON(sampleMotion(parse(editor.value), 30)), 'application/json');
});
document.getElementById('bvh')?.addEventListener('click', () => {
  download(`${slug()}.bvh`, toBVH(sampleMotion(parse(editor.value), 30)), 'text/plain');
});

render();
