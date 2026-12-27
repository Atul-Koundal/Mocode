import { parse, sampleAt, totalDuration } from '@mocode/parser';
import { createViewer } from '@mocode/render';
import { encodeShare, readShareFromHash } from '@mocode/share';
import { sampleMotion, toBVH, toJSON, unityBundle } from '@mocode/export';
import {
  appendResetStep,
  duplicateStep,
  groupForBone,
  mirrorStep,
  setChannel,
  sliderSpecs,
  stepBlocks,
  stepEndTimes,
  valueAtStepEnd
} from '@mocode/edit';
import { JOINT_GROUPS, isSidedGroup, type BodySide, type JointGroup } from '@mocode/parser';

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

// ---------------------------------------------------------------- pose panel
// Thin glue over @mocode/edit: every change is a text edit on the editor's source,
// so what you drag is what you can read, diff and commit.

const stepSelect = document.getElementById('pose-step') as HTMLSelectElement;
const groupSelect = document.getElementById('pose-group') as HTMLSelectElement;
const sideSelect = document.getElementById('pose-side') as HTMLSelectElement;
const sideWrap = document.getElementById('pose-side-wrap') as HTMLElement;
const sliders = document.getElementById('sliders') as HTMLDivElement;

let selectedStep = 0;
let selectedGroup: JointGroup = 'knees';

function selectedSide(): BodySide | undefined {
  return isSidedGroup(selectedGroup) && sideSelect.value !== '' ? (sideSelect.value as BodySide) : undefined;
}

function seekToStepEnd(): void {
  const end = stepEndTimes(parse(editor.value))[selectedStep];
  if (end === undefined) return;
  viewer.pause();
  playPause.textContent = 'play';
  viewer.setTime(end);
}

function refreshPanel(): void {
  const blocks = stepBlocks(editor.value);
  selectedStep = Math.min(selectedStep, Math.max(0, blocks.length - 1));
  stepSelect.replaceChildren(
    ...blocks.map((b) => {
      const option = document.createElement('option');
      option.value = String(b.index);
      option.textContent = `${b.index + 1}. ${b.name}`;
      return option;
    })
  );
  stepSelect.value = String(selectedStep);

  if (groupSelect.options.length === 0) {
    for (const group of JOINT_GROUPS) {
      const option = document.createElement('option');
      option.value = group;
      option.textContent = group;
      groupSelect.append(option);
    }
  }
  groupSelect.value = selectedGroup;
  sideWrap.style.display = isSidedGroup(selectedGroup) ? '' : 'none';

  sliders.replaceChildren();
  if (blocks.length === 0) return;
  for (const spec of sliderSpecs(selectedGroup)) {
    const row = document.createElement('div');
    row.className = 'slider';
    const label = document.createElement('span');
    label.textContent = spec.label;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);
    const output = document.createElement('output');
    const show = (): void => {
      const side = selectedSide();
      const value = valueAtStepEnd(editor.value, selectedStep, { group: spec.group, channel: spec.channel, ...(side === undefined ? {} : { side }) });
      input.value = String(value);
      output.textContent = `${value.toFixed(spec.unit === ' m' ? 2 : 1)}${spec.unit}`;
    };
    show();
    input.addEventListener('input', () => {
      const side = selectedSide();
      editor.value = setChannel(editor.value, selectedStep, { group: spec.group, channel: spec.channel, ...(side === undefined ? {} : { side }) }, Number(input.value));
      render();
      seekToStepEnd();
      output.textContent = `${Number(input.value).toFixed(spec.unit === ' m' ? 2 : 1)}${spec.unit}`;
    });
    row.append(label, input, output);
    sliders.append(row);
  }
}

stepSelect.addEventListener('change', () => {
  selectedStep = Number(stepSelect.value);
  refreshPanel();
  seekToStepEnd();
});
groupSelect.addEventListener('change', () => {
  selectedGroup = groupSelect.value as JointGroup;
  refreshPanel();
});
sideSelect.addEventListener('change', refreshPanel);
editor.addEventListener('input', refreshPanel);

function apply(next: string, step = selectedStep): void {
  editor.value = next;
  selectedStep = step;
  render();
  refreshPanel();
  seekToStepEnd();
}

document.getElementById('mirror-step')?.addEventListener('click', () => apply(mirrorStep(editor.value, selectedStep)));
document.getElementById('copy-step')?.addEventListener('click', () => apply(duplicateStep(editor.value, selectedStep), selectedStep + 1));
document.getElementById('copy-mirrored')?.addEventListener('click', () => apply(duplicateStep(editor.value, selectedStep, { mirror: true }), selectedStep + 1));
document.getElementById('reset-stand')?.addEventListener('click', () => {
  const next = appendResetStep(editor.value);
  apply(next, Math.max(0, stepBlocks(next).length - 1));
});
document.getElementById('bundle')?.addEventListener('click', () => {
  const { name, bytes } = unityBundle(parse(editor.value));
  const url = URL.createObjectURL(new Blob([bytes.slice()], { type: 'application/zip' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}-unity.zip`;
  link.click();
  URL.revokeObjectURL(url);
});

// Click Mr MO to pick the joint under the pointer.
viewport.addEventListener('click', (event) => {
  const bone = viewer.pick(event.clientX, event.clientY);
  const hit = bone === null ? undefined : groupForBone(bone);
  if (hit === undefined) return;
  selectedGroup = hit.group;
  sideSelect.value = hit.side ?? '';
  refreshPanel();
});

render();
refreshPanel();
