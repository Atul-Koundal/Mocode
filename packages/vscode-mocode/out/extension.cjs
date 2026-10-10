"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/extension.ts
var extension_exports = {};
__export(extension_exports, {
  activate: () => activate,
  deactivate: () => deactivate
});
module.exports = __toCommonJS(extension_exports);
var vscode = __toESM(require("vscode"));

// ../mocode-parser/src/joints.ts
var r = (min, max) => ({ min, max });
var JOINTS = {
  spine: { flex: r(-30, 90), rotate: r(-45, 45) },
  chest: { flex: r(-20, 40), rotate: r(-35, 35) },
  neck: { flex: r(-50, 50), rotate: r(-70, 70) },
  shoulders: { flex: r(-60, 180), abduct: r(-30, 180) },
  elbows: { flex: r(0, 150) },
  hips: { flex: r(-25, 130), abduct: r(-15, 45) },
  knees: { flex: r(0, 150) },
  ankles: { dorsiflex: r(-45, 30) }
};
var JOINT_GROUPS = Object.keys(JOINTS);
function isJointGroup(name) {
  return Object.prototype.hasOwnProperty.call(JOINTS, name);
}
var ACTIONS = {
  flex: { channel: "flex", sign: 1 },
  extend: { channel: "flex", sign: -1 },
  rotate: { channel: "rotate", sign: 1 },
  abduct: { channel: "abduct", sign: 1 },
  adduct: { channel: "abduct", sign: -1 },
  dorsiflex: { channel: "dorsiflex", sign: 1 },
  plantarflex: { channel: "dorsiflex", sign: -1 }
};
var ACTION_NAMES = Object.keys(ACTIONS);
function channelKey(group, channel) {
  return `${group}.${channel}`;
}
function rangeOf(group, channel) {
  return JOINTS[group][channel];
}
function channelsOf(group) {
  return Object.keys(JOINTS[group]);
}
function actionsOf(group) {
  const channels = new Set(channelsOf(group));
  return ACTION_NAMES.filter((a) => channels.has(ACTIONS[a].channel));
}
var SIDED_GROUPS = ["shoulders", "elbows", "hips", "knees", "ankles"];
function isSidedGroup(group) {
  return SIDED_GROUPS.includes(group);
}
function sideKey(base, side) {
  return `${base}.${side}`;
}

// ../mocode-parser/src/diagnostics.ts
function editDistance(a, b) {
  const prev = new Array(b.length + 1);
  const curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}
function didYouMean(word, candidates) {
  let best;
  let bestScore = Number.POSITIVE_INFINITY;
  const limit = Math.max(2, Math.floor(word.length / 2));
  for (const candidate of candidates) {
    const score = editDistance(word.toLowerCase(), candidate.toLowerCase());
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best !== void 0 && bestScore <= limit ? best : void 0;
}
function hint(word, candidates) {
  const suggestion = didYouMean(word, candidates);
  return suggestion === void 0 ? "" : ` \u2014 did you mean "${suggestion}"?`;
}

// ../mocode-parser/src/ir.ts
var TIMINGS = ["settle", "drive", "flow", "snap", "linear"];
var DEFAULT_TIMING = "flow";

// ../mocode-parser/src/parse.ts
var STEP_RE = /^step\s+"([^"]*)"\s*(.*)$/;
var HEADER_RE = /^mocode\s+([A-Za-z][\w-]*)\s+"([^"]*)"\s*$/;
function isTiming(word) {
  return TIMINGS.includes(word);
}
function stripComment(line) {
  let inString = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inString = !inString;
    else if (ch === "#" && !inString) return line.slice(0, i);
  }
  return line;
}
function parse(source) {
  const diagnostics = [];
  const add = (code, message, line, column, severity = "error") => {
    diagnostics.push({ code, message, line, column, severity });
  };
  let kind = "exercise";
  let title = "";
  let rig = "humanoid";
  let startPose = "standing";
  let repeat = 1;
  let sawHeader = false;
  const steps = [];
  try {
    const lines = source.split(/\r\n|\r|\n/);
    for (let index = 0; index < lines.length; index++) {
      const lineNo = index + 1;
      const raw = lines[index] ?? "";
      const noComment = stripComment(raw);
      const text = noComment.trim();
      if (text === "") continue;
      const indent = noComment.length - noComment.trimStart().length;
      const col = indent + 1;
      const quotes = (text.match(/"/g) ?? []).length;
      if (quotes % 2 === 1) {
        add("unterminated-string", "Unterminated string literal.", lineNo, text.indexOf('"') + col);
        continue;
      }
      const current = steps.length > 0 ? steps[steps.length - 1] : void 0;
      const firstWord = text.split(/[\s:]+/, 1)[0] ?? "";
      if (firstWord === "mocode") {
        const m = HEADER_RE.exec(text);
        if (m === null) {
          add("bad-header", 'Expected: mocode <kind> "<title>".', lineNo, col);
        } else {
          kind = m[1];
          title = m[2];
          sawHeader = true;
        }
        continue;
      }
      if (firstWord === "rig") {
        const m = /^rig\s+([A-Za-z][\w-]*)\s*$/.exec(text);
        if (m === null) add("bad-header", "Expected: rig <name>.", lineNo, col);
        else rig = m[1];
        continue;
      }
      if (firstWord === "pose") {
        const m = /^pose\s+start\s*=\s*([A-Za-z][\w-]*)\s*$/.exec(text);
        if (m === null) add("bad-header", "Expected: pose start = <name>.", lineNo, col);
        else startPose = m[1];
        continue;
      }
      if (firstWord === "repeat") {
        const m = /^repeat\s+(-?\d+)\s*$/.exec(text);
        if (m === null) {
          add("bad-repeat", "Expected: repeat <n>, where n is a whole number.", lineNo, col);
        } else {
          const n = Number.parseInt(m[1], 10);
          if (n < 1) add("bad-repeat", `Repeat count must be at least 1, got ${n}.`, lineNo, col);
          else repeat = n;
        }
        continue;
      }
      if (firstWord === "step") {
        const m = STEP_RE.exec(text);
        if (m === null) {
          add("bad-step", 'Expected: step "<name>" <seconds>s [timing]:', lineNo, col);
          continue;
        }
        const name = m[1];
        const rest = (m[2] ?? "").replace(/:\s*$/, "").trim();
        const words = rest === "" ? [] : rest.split(/\s+/);
        const durationWord = words[0];
        const durationCol = col + text.indexOf(rest === "" ? '"' : rest);
        let durationSeconds = 1;
        if (durationWord === void 0 || !/^\d*\.?\d+s$/.test(durationWord)) {
          add("bad-duration", "Expected a duration such as 1.6s.", lineNo, durationCol);
        } else {
          const value = Number.parseFloat(durationWord.slice(0, -1));
          if (!Number.isFinite(value) || value <= 0) {
            add("bad-duration", "Step duration must be greater than zero.", lineNo, durationCol);
          } else {
            durationSeconds = value;
          }
        }
        let timing = DEFAULT_TIMING;
        const timingWord = words[1];
        if (timingWord !== void 0) {
          if (isTiming(timingWord)) {
            timing = timingWord;
          } else {
            add(
              "unknown-timing",
              `Unknown timing curve "${timingWord}"${hint(timingWord, TIMINGS)}`,
              lineNo,
              col + text.lastIndexOf(timingWord)
            );
          }
        }
        steps.push({ name, durationSeconds, timing, targets: {}, cues: [], groundLock: "none", line: lineNo });
        continue;
      }
      if (firstWord === "cue") {
        const m = /^cue\s+"([^"]*)"\s*$/.exec(text);
        if (current === void 0) {
          add("outside-step", "A cue must appear inside a step.", lineNo, col);
          continue;
        }
        if (m === null) add("bad-header", 'Expected: cue "<text>".', lineNo, col);
        else current.cues.push(m[1]);
        continue;
      }
      if (firstWord === "ground-lock") {
        const m = /^ground-lock\s*:\s*(\S+)\s*$/.exec(text);
        if (current === void 0) {
          add("outside-step", "A ground-lock must appear inside a step.", lineNo, col);
          continue;
        }
        if (m === null || m[1] !== "feet" && m[1] !== "none") {
          add("bad-ground-lock", "Expected: ground-lock: feet | none.", lineNo, col);
        } else {
          current.groundLock = m[1];
        }
        continue;
      }
      const jm = /^(?:(left|right)\.)?([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(text);
      if (jm === null) {
        add("unknown-directive", `Unrecognised line "${firstWord}".`, lineNo, col);
        continue;
      }
      const sideWord = jm[1];
      const groupWord = jm[2];
      const body = jm[3].trim();
      const groupCol = col + (sideWord === void 0 ? 0 : sideWord.length + 1);
      if (!isJointGroup(groupWord)) {
        add("unknown-group", `Unknown joint group "${groupWord}"${hint(groupWord, JOINT_GROUPS)}`, lineNo, groupCol);
        continue;
      }
      if (sideWord !== void 0 && !isSidedGroup(groupWord)) {
        add("bad-side", `"${groupWord}" is a midline group and has no ${sideWord} side.`, lineNo, col);
        continue;
      }
      if (current === void 0) {
        add("outside-step", "A joint line must appear inside a step.", lineNo, col);
        continue;
      }
      const group = groupWord;
      if (body === "") {
        add("missing-value", `No action given for "${group}".`, lineNo, col + text.length);
        continue;
      }
      for (const part of body.split(",")) {
        const trimmed = part.trim();
        if (trimmed === "") continue;
        const partCol = col + text.indexOf(trimmed);
        const tokens = trimmed.split(/\s+/);
        const actionWord = tokens[0];
        const valueWord = tokens[1];
        const action = Object.prototype.hasOwnProperty.call(ACTIONS, actionWord) ? ACTIONS[actionWord] : void 0;
        if (action === void 0) {
          add("unknown-action", `Unknown action "${actionWord}"${hint(actionWord, actionsOf(group))}`, lineNo, partCol);
          continue;
        }
        const channel = action.channel;
        const range = rangeOf(group, channel);
        if (range === void 0) {
          add(
            "unknown-action",
            `"${group}" has no "${actionWord}" channel${hint(actionWord, actionsOf(group))}`,
            lineNo,
            partCol
          );
          continue;
        }
        if (valueWord === void 0) {
          add("missing-value", `"${actionWord}" needs an angle in degrees.`, lineNo, partCol + actionWord.length);
          continue;
        }
        if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(valueWord)) {
          add("bad-number", `"${valueWord}" is not a number of degrees.`, lineNo, partCol + trimmed.indexOf(valueWord));
          continue;
        }
        let value = Number.parseFloat(valueWord) * action.sign;
        const baseKey = channelKey(group, channel);
        const key = sideWord === void 0 ? baseKey : sideKey(baseKey, sideWord === "left" ? "L" : "R");
        if (Object.prototype.hasOwnProperty.call(current.targets, key)) {
          add("duplicate-channel", `"${key}" is set twice in this step.`, lineNo, partCol, "warning");
        }
        if (value < range.min || value > range.max) {
          const clamped = Math.min(range.max, Math.max(range.min, value));
          add(
            "out-of-range",
            `${value}\xB0 is outside the range for ${key} (${range.min}\u2026${range.max}); clamped to ${clamped}\xB0.`,
            lineNo,
            partCol + trimmed.indexOf(valueWord),
            "warning"
          );
          value = clamped;
        }
        delete current.targets[key];
        current.targets[key] = value;
      }
    }
    if (!sawHeader) {
      add("missing-header", 'Missing header line: mocode <kind> "<title>".', 1, 1);
    }
    if (steps.length === 0) {
      add("no-steps", "This document contains no steps, so nothing moves.", 1, 1);
    }
  } catch (error) {
    add("internal-error", `Internal parser error: ${String(error)}`, 1, 1);
  }
  const frozen = steps.map((s) => ({
    name: s.name,
    durationSeconds: s.durationSeconds,
    timing: s.timing,
    targets: { ...s.targets },
    cues: [...s.cues],
    groundLock: s.groundLock,
    line: s.line
  }));
  return { kind, title, rig, startPose, repeat, steps: frozen, diagnostics };
}

// src/extension.ts
var LANGUAGE = "mocode";
function rangeFor(document, d) {
  const line = Math.min(Math.max(d.line - 1, 0), document.lineCount - 1);
  const text = document.lineAt(line).text;
  const start = Math.min(Math.max(d.column - 1, 0), text.length);
  const match = /^[^\s,:"]+/.exec(text.slice(start));
  const end = match === null ? Math.min(start + 1, text.length) : start + match[0].length;
  return new vscode.Range(line, start, line, Math.max(end, start));
}
function refresh(document, collection) {
  if (document.languageId !== LANGUAGE) return;
  const doc = parse(document.getText());
  collection.set(
    document.uri,
    doc.diagnostics.map((d) => {
      const item = new vscode.Diagnostic(
        rangeFor(document, d),
        d.message,
        d.severity === "error" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning
      );
      item.code = d.code;
      item.source = "mocode";
      return item;
    })
  );
}
var completions = {
  provideCompletionItems(document, position) {
    const before = document.lineAt(position.line).text.slice(0, position.character);
    const afterColon = /^\s*(?:(?:left|right)\.)?([A-Za-z][\w-]*)\s*:(?:.*,)?\s*[A-Za-z]*$/.exec(before);
    if (afterColon !== null && isJointGroup(afterColon[1])) {
      const group = afterColon[1];
      return actionsOf(group).map((name) => {
        const channel = ACTIONS[name].channel;
        const range = rangeOf(group, channel);
        const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Function);
        item.detail = range === void 0 ? void 0 : `${channel}: ${range.min}\u2026${range.max}\xB0`;
        return item;
      });
    }
    if (/^\s*[A-Za-z.]*$/.test(before)) {
      const items = [];
      for (const group of JOINT_GROUPS) {
        items.push(new vscode.CompletionItem(`${group}:`, vscode.CompletionItemKind.Field));
        if (isSidedGroup(group)) {
          items.push(new vscode.CompletionItem(`left.${group}:`, vscode.CompletionItemKind.Field));
          items.push(new vscode.CompletionItem(`right.${group}:`, vscode.CompletionItemKind.Field));
        }
      }
      for (const word of ["step", "cue", "ground-lock:", "repeat"]) {
        items.push(new vscode.CompletionItem(word, vscode.CompletionItemKind.Keyword));
      }
      return items;
    }
    return void 0;
  }
};
function activate(context) {
  const collection = vscode.languages.createDiagnosticCollection(LANGUAGE);
  context.subscriptions.push(
    collection,
    vscode.workspace.onDidOpenTextDocument((d) => refresh(d, collection)),
    vscode.workspace.onDidChangeTextDocument((e) => refresh(e.document, collection)),
    vscode.workspace.onDidCloseTextDocument((d) => collection.delete(d.uri)),
    vscode.languages.registerCompletionItemProvider({ language: LANGUAGE }, completions, ":", " ", ".")
  );
  for (const document of vscode.workspace.textDocuments) refresh(document, collection);
}
function deactivate() {
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  activate,
  deactivate
});
//# sourceMappingURL=extension.cjs.map
