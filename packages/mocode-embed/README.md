# @mocode/embed

`<mocode-player>`: a movement in one tag.

```html
<mocode-player src="squat.mocode"></mocode-player>

<mocode-player paused>
  <script type="text/mocode">
    mocode exercise "Raise" ...
  </script>
</mocode-player>

<script type="module">
  import { defineMocodePlayer } from '@mocode/embed';
  defineMocodePlayer();
</script>
```

- `src` — URL of a `.mocode` file; `paused` — do not autoplay.
- `player.source = '...'` sets the document programmatically.
- `mocode-diagnostics` fires with `detail: Diagnostic[]` after every parse.

Needs WebGL; without it the element shows a message instead of throwing. Not unit
tested — it needs a browser — so check `playground/embed.html` after changes.
