export const frontMatter = /^---[ \t]*\r?\n(?:[^\n]*\n)*?---[ \t]*(?:\r?\n|$)/;

export function noteHomeVisibility(source) {
  const header = source.match(frontMatter)?.[0];
  if (!header) return null;
  const levels = [...header.matchAll(/^visibility[ \t]*:[ \t]*([^\r\n]*)/gm)];
  if (levels.length > 1) return null;
  if (levels.length) {
    return levels[0][1].match(/^(["']?)(public|guest|admin)\1(?:[ \t]+#.*)?[ \t]*$/)?.[2] ?? null;
  }
  const legacy = header.match(/^hide_from_home[ \t]*:[ \t]*([^\r\n]*)/m);
  return legacy && !/^(false|no|off)(?:[ \t]+#.*)?[ \t]*$/i.test(legacy[1]) ? "admin" : "public";
}

export function setNoteHomeVisibility(source, level) {
  if (!["public", "guest", "admin"].includes(level)) return source;
  return source.replace(frontMatter, header => {
    const clean = header.replace(/^(?:visibility|hide_from_home)[ \t]*:[^\r\n]*\r?\n/gm, "");
    return clean.replace(/\r?\n/, newline => newline + "visibility: " + level + newline);
  });
}

function insideFence(lines) {
  let open;
  for (const line of lines) {
    const match = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (!match) continue;
    const [, marker, rest] = match;
    if (!open) {
      if (marker[0] !== "`" || !rest.includes("`")) open = marker;
    } else if (marker[0] === open[0] && marker.length >= open.length && !rest.trim()) {
      open = undefined;
    }
  }
  return Boolean(open);
}

function tableRow(line) {
  if (!line || /^(?: {4}|\t| {0,3}>)/.test(line)) return null;
  const value = line.trim();
  const cells = [""];
  for (let index = 0; index < value.length; index++) {
    const letter = value[index];
    if (letter === "\\" && index + 1 < value.length) {
      cells[cells.length - 1] += letter + value[++index];
    } else if (letter === "|") {
      cells.push("");
    } else {
      cells[cells.length - 1] += letter;
    }
  }
  if (cells.length === 1) return null;
  const leftEdge = value.startsWith("|");
  const rightEdge = cells.at(-1) === "";
  if (leftEdge) cells.shift();
  if (rightEdge) cells.pop();
  return cells.length ? { cells: cells.map((cell) => cell.trim()), framed: leftEdge && rightEdge } : null;
}

function isSeparator(row) {
  return row?.cells.every((cell) => /^:?-+:?$/.test(cell));
}

function tableColumns(previousLines, row) {
  if (isSeparator(row)) {
    const header = tableRow(previousLines.at(-1));
    if (header?.cells.length === row.cells.length && !isSeparator(header)) return row.cells.length;
  }
  for (let index = previousLines.length - 1; index > 0; index--) {
    const candidate = tableRow(previousLines[index]);
    if (!candidate) break;
    if (!isSeparator(candidate)) continue;
    const header = tableRow(previousLines[index - 1]);
    if (header?.cells.length === candidate.cells.length && !isSeparator(header)) return header.cells.length;
  }
  return 0;
}

export function markdownContinuation(source, caret) {
  const lineStart = source.slice(0, caret).lastIndexOf("\n") + 1;
  const nextLine = source.indexOf("\n", caret);
  const lineEnd = nextLine < 0 ? source.length : nextLine;
  const line = source.slice(lineStart, lineEnd);
  if (!line.trim() || /^(?: {4}|\t| {0,3}(?:>|`{3,}|~{3,}))/.test(line)) return null;
  const row = tableRow(line);
  const list = line.match(/^( {0,3})([-+*]|\d{1,9}[.)])([ \t]+)(?:\[([ xX])\](?:[ \t]+|$))?(.*)$/);
  if (!row && !list) return null;

  const metadata = source.match(frontMatter);
  const bodyStart = metadata?.[0].length ?? 0;
  if (lineStart < bodyStart) return null;
  const previousLines = source.slice(bodyStart, lineStart).split("\n");
  previousLines.pop();
  if (insideFence(previousLines)) return null;

  const indent = line.match(/^ */)[0];
  const remainder = source.slice(caret, lineEnd).trim();
  if (row && !/[^| \t]/.test(remainder)) {
    const columns = tableColumns(previousLines, row);
    const following = tableRow(source.slice(lineEnd + 1).split("\n", 1)[0]);
    const newTable = !columns && row.framed && row.cells.length > 1 && row.cells.some(Boolean) &&
      !list && !isSeparator(row) && !isSeparator(following) && !previousLines.at(-1)?.trim();
    if (columns || newTable) {
      if (columns && row.cells.every((cell) => !cell)) {
        return { start: lineStart, end: lineEnd, text: "", caret: 0 };
      }
      const separator = newTable ? "\n" + indent + "|" + " --- |".repeat(row.cells.length) : "";
      const text = separator + "\n" + indent + "|" + "   |".repeat(columns || row.cells.length);
      return { start: lineEnd, end: lineEnd, text, caret: separator.length + indent.length + 3 };
    }
  }

  if (!list || remainder || /^ {0,3}(?:(?:- *){3,}|(?:\* *){3,})$/.test(line)) return null;
  const [, spacing, marker, gap, task, content] = list;
  if (!content.trim()) return { start: lineStart, end: lineEnd, text: spacing, caret: spacing.length };
  const nextMarker = /^\d/.test(marker) ? Number(marker.slice(0, -1)) + 1 + marker.at(-1) : marker;
  const text = "\n" + spacing + nextMarker + gap + (task === undefined ? "" : "[ ] ");
  return { start: lineEnd, end: lineEnd, text, caret: text.length };
}
