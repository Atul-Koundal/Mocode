import * as vscode from 'vscode';
import {
  actionsOf,
  isJointGroup,
  isSidedGroup,
  JOINT_GROUPS,
  parse,
  rangeOf,
  ACTIONS,
  type Diagnostic
} from '@mocode/parser';

const LANGUAGE = 'mocode';

/** Highlight the offending word rather than the whole line. */
function rangeFor(document: vscode.TextDocument, d: Diagnostic): vscode.Range {
  const line = Math.min(Math.max(d.line - 1, 0), document.lineCount - 1);
  const text = document.lineAt(line).text;
  const start = Math.min(Math.max(d.column - 1, 0), text.length);
  const match = /^[^\s,:"]+/.exec(text.slice(start));
  const end = match === null ? Math.min(start + 1, text.length) : start + match[0].length;
  return new vscode.Range(line, start, line, Math.max(end, start));
}

function refresh(document: vscode.TextDocument, collection: vscode.DiagnosticCollection): void {
  if (document.languageId !== LANGUAGE) return;
  const doc = parse(document.getText());
  collection.set(
    document.uri,
    doc.diagnostics.map((d) => {
      const item = new vscode.Diagnostic(
        rangeFor(document, d),
        d.message,
        d.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning
      );
      item.code = d.code;
      item.source = 'mocode';
      return item;
    })
  );
}

const completions: vscode.CompletionItemProvider = {
  provideCompletionItems(document, position) {
    const before = document.lineAt(position.line).text.slice(0, position.character);

    const afterColon = /^\s*(?:(?:left|right)\.)?([A-Za-z][\w-]*)\s*:(?:.*,)?\s*[A-Za-z]*$/.exec(before);
    if (afterColon !== null && isJointGroup(afterColon[1]!)) {
      const group = afterColon[1]!;
      return actionsOf(group).map((name) => {
        const channel = ACTIONS[name]!.channel;
        const range = rangeOf(group, channel);
        const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Function);
        item.detail = range === undefined ? undefined : `${channel}: ${range.min}…${range.max}°`;
        return item;
      });
    }

    if (/^\s*[A-Za-z.]*$/.test(before)) {
      const items: vscode.CompletionItem[] = [];
      for (const group of JOINT_GROUPS) {
        items.push(new vscode.CompletionItem(`${group}:`, vscode.CompletionItemKind.Field));
        if (isSidedGroup(group)) {
          items.push(new vscode.CompletionItem(`left.${group}:`, vscode.CompletionItemKind.Field));
          items.push(new vscode.CompletionItem(`right.${group}:`, vscode.CompletionItemKind.Field));
        }
      }
      for (const word of ['step', 'cue', 'ground-lock:', 'repeat']) {
        items.push(new vscode.CompletionItem(word, vscode.CompletionItemKind.Keyword));
      }
      return items;
    }
    return undefined;
  }
};

export function activate(context: vscode.ExtensionContext): void {
  const collection = vscode.languages.createDiagnosticCollection(LANGUAGE);
  context.subscriptions.push(
    collection,
    vscode.workspace.onDidOpenTextDocument((d) => refresh(d, collection)),
    vscode.workspace.onDidChangeTextDocument((e) => refresh(e.document, collection)),
    vscode.workspace.onDidCloseTextDocument((d) => collection.delete(d.uri)),
    vscode.languages.registerCompletionItemProvider({ language: LANGUAGE }, completions, ':', ' ', '.')
  );
  for (const document of vscode.workspace.textDocuments) refresh(document, collection);
}

export function deactivate(): void {}
