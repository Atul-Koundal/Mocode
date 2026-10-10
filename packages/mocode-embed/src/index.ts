import { parse, type Diagnostic, type MocodeDocument } from '@mocode/parser';
import { createViewer, type Viewer } from '@mocode/render';

/**
 * <mocode-player> — drop a movement into any page.
 *
 *   <mocode-player src="/squat.mocode"></mocode-player>
 *
 *   <mocode-player>
 *     <script type="text/mocode">
 *       mocode exercise "Squat" ...
 *     </script>
 *   </mocode-player>
 *
 * Attributes: `src` (URL of a .mocode file), `paused` (do not autoplay).
 * Property: `source` (string). Event: `mocode-diagnostics` with `detail: Diagnostic[]`.
 */
export class MocodePlayer extends HTMLElement {
  static readonly observedAttributes = ['src', 'paused'];

  private viewer: Viewer | null = null;
  private observer: ResizeObserver | null = null;
  private text = '';
  private loadToken = 0;

  get source(): string {
    return this.text;
  }

  set source(value: string) {
    this.text = value;
    this.apply();
  }

  get document(): MocodeDocument {
    return parse(this.text);
  }

  connectedCallback(): void {
    const root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { display: block; position: relative; min-height: 240px; background: #11141a; }
        .stage { position: absolute; inset: 0; }
        canvas { display: block; width: 100%; height: 100%; }
      </style>
      <div class="stage"></div>`;
    const stage = root.querySelector('.stage') as HTMLElement;

    try {
      this.viewer = createViewer(stage);
    } catch {
      stage.textContent = 'WebGL is not available.';
      return;
    }
    this.observer = new ResizeObserver(() => this.viewer?.resize());
    this.observer.observe(this);

    this.syncPaused();
    const inline = this.querySelector('script[type="text/mocode"]')?.textContent;
    if (this.hasAttribute('src')) void this.load(this.getAttribute('src') ?? '');
    else if (inline !== undefined && inline !== null) this.source = inline;
  }

  disconnectedCallback(): void {
    this.observer?.disconnect();
    this.viewer?.dispose();
    this.viewer = null;
    this.observer = null;
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (this.viewer === null) return;
    if (name === 'src' && value !== null) void this.load(value);
    if (name === 'paused') this.syncPaused();
  }

  private syncPaused(): void {
    if (this.hasAttribute('paused')) this.viewer?.pause();
    else this.viewer?.play();
  }

  private async load(url: string): Promise<void> {
    const token = ++this.loadToken;
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      const text = await response.text();
      if (token === this.loadToken) this.source = text;
    } catch (error) {
      if (token !== this.loadToken) return;
      const diagnostic: Diagnostic = {
        code: 'internal-error',
        message: `Could not load "${url}": ${String(error)}`,
        line: 1,
        column: 1,
        severity: 'error'
      };
      this.dispatchEvent(new CustomEvent('mocode-diagnostics', { detail: [diagnostic] }));
    }
  }

  private apply(): void {
    if (this.viewer === null) return;
    const doc = parse(this.text);
    this.viewer.setDocument(doc);
    this.dispatchEvent(new CustomEvent('mocode-diagnostics', { detail: doc.diagnostics }));
  }
}

export function defineMocodePlayer(tag = 'mocode-player'): void {
  if (typeof customElements !== 'undefined' && customElements.get(tag) === undefined) {
    customElements.define(tag, MocodePlayer);
  }
}
