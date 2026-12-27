import {
  AmbientLight,
  BufferGeometry,
  Color,
  DirectionalLight,
  GridHelper,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Raycaster,
  Scene,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer
} from 'three';
import { sampleAt, totalDuration, type MocodeDocument } from '@mocode/parser';
import { BONES } from './rig.js';
import { attachMrMo } from './mrmo.js';
import { createSkeleton, nodeOf, poseSkeleton, worldPosition, type Skeleton } from './skeleton.js';

export type CharacterMode = 'mo' | 'stick';

export interface ViewerOptions {
  readonly background?: number;
  /** Mr MO (default) or the bare debug skeleton. */
  readonly character?: CharacterMode;
}

export interface Viewer {
  readonly skeleton: Skeleton;
  setDocument(doc: MocodeDocument): void;
  setTime(seconds: number): void;
  play(): void;
  pause(): void;
  readonly playing: boolean;
  character: CharacterMode;
  setCharacter(mode: CharacterMode): void;
  /** The bone under a screen point (client coordinates), or null. Mr MO only. */
  pick(clientX: number, clientY: number): string | null;
  time: number;
  duration: number;
  onTime?: (seconds: number, duration: number) => void;
  resize(): void;
  dispose(): void;
}

/** A small orbiting viewport. Browser only: it needs WebGL. */
export function createViewer(container: HTMLElement, options: ViewerOptions = {}): Viewer {
  const scene = new Scene();
  scene.background = new Color(options.background ?? 0x11141a);

  const camera = new PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(2.6, 1.5, 3.2);
  camera.lookAt(new Vector3(0, 0.9, 0));

  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.appendChild(renderer.domElement);

  scene.add(new AmbientLight(0xffffff, 0.6));
  const key = new DirectionalLight(0xffffff, 1.1);
  key.position.set(3, 6, 4);
  scene.add(key);
  scene.add(new GridHelper(8, 16, 0x334155, 0x1f2733));

  const skeleton = createSkeleton();
  scene.add(skeleton.root);

  const jointMaterial = new MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4 });
  const segments: { line: Line; from: string; to: string }[] = [];
  const stick: { visible: boolean }[] = [];

  for (const spec of BONES) {
    const joint = new Mesh(new SphereGeometry(0.022, 12, 8), jointMaterial);
    nodeOf(skeleton, spec.name).add(joint);
    stick.push(joint);
    if (spec.parent !== null) {
      const line = new Line(
        new BufferGeometry().setFromPoints([new Vector3(), new Vector3()]),
        new LineBasicMaterial({ color: 0x9ecbff })
      );
      scene.add(line);
      stick.push(line);
      segments.push({ line, from: spec.parent, to: spec.name });
    }
  }
  const mo = attachMrMo(skeleton);
  let character: CharacterMode = options.character ?? 'mo';
  const showCharacter = (mode: CharacterMode): void => {
    character = mode;
    for (const mesh of mo) mesh.visible = mode === 'mo';
    for (const object of stick) object.visible = mode === 'stick';
  };
  showCharacter(character);

  let doc: MocodeDocument | null = null;
  let time = 0;
  let duration = 0;
  let playing = true;
  let last = performance.now();
  let frame = 0;

  function pose(): void {
    if (doc === null) return;
    const sample = sampleAt(doc, time);
    poseSkeleton(skeleton, sample.channels, sample.groundLock);
    for (const segment of segments) {
      const a = worldPosition(skeleton, segment.from);
      const b = worldPosition(skeleton, segment.to);
      segment.line.geometry.setFromPoints([a, b]);
    }
  }

  function resize(): void {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  const api: Viewer = {
    skeleton,
    setDocument(next: MocodeDocument): void {
      doc = next;
      duration = totalDuration(next);
      api.duration = duration;
      if (time > duration) time = 0;
      pose();
    },
    setTime(seconds: number): void {
      time = duration > 0 ? Math.min(duration, Math.max(0, seconds)) : 0;
      api.time = time;
      pose();
    },
    play(): void {
      playing = true;
    },
    pause(): void {
      playing = false;
    },
    get playing(): boolean {
      return playing;
    },
    get character(): CharacterMode {
      return character;
    },
    set character(mode: CharacterMode) {
      showCharacter(mode);
    },
    setCharacter(mode: CharacterMode): void {
      showCharacter(mode);
    },
    pick(clientX: number, clientY: number): string | null {
      if (character !== 'mo') return null;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      const ndc = new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1));
      const raycaster = new Raycaster();
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.intersectObjects(mo, false)[0];
      return hit?.object.parent?.name ?? null;
    },
    time: 0,
    duration: 0,
    resize,
    dispose(): void {
      cancelAnimationFrame(frame);
      renderer.dispose();
      renderer.domElement.remove();
    }
  };

  function tick(now: number): void {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (playing && duration > 0) {
      time = (time + dt) % duration;
      api.time = time;
      pose();
      api.onTime?.(time, duration);
    }
    renderer.render(scene, camera);
  }

  resize();
  window.addEventListener('resize', resize);
  frame = requestAnimationFrame(tick);
  return api;
}
