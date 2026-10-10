# mocode for VS Code

Syntax highlighting, live diagnostics and completions for `.mocode` files.
Diagnostics come from the real `@mocode/parser` (bundled into the extension), so
the editor, the playground and the CLI always agree — same codes, same line and
column, same "did you mean" hints.

## Try it

```bash
npm install
npm run build -w mocode-vscode
```

Then press **F5** with the repo open (the root `.vscode/launch.json` starts an
Extension Development Host) and open any file in `spec/examples/`.

## Package it

```bash
cd packages/vscode-mocode && npx @vscode/vsce package --no-dependencies
```
