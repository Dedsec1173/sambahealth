// Small helpers to turn the model's markdown pipe tables into rows. The
// assistant is asked not to write tables, but older replies still contain
// them; the companion screen renders those as real tables instead of raw text.

/// Split one table line into trimmed cells, or return null when the line is
/// not a table row (no pipe, or fewer than two cells).
List<String>? companionTableCells(String line) {
  final text = line.trim();
  if (!text.contains('|')) return null;
  var inner = text;
  if (inner.startsWith('|')) inner = inner.substring(1);
  if (inner.endsWith('|')) inner = inner.substring(0, inner.length - 1);
  final cells = inner.split('|').map((cell) => cell.trim()).toList();
  if (cells.length < 2) return null;
  return cells;
}

/// True for the `|---|---|` divider row under a markdown table header.
bool isCompanionTableSeparator(List<String> cells) {
  if (cells.isEmpty) return false;
  final pattern = RegExp(r'^:?-{1,}:?$');
  return cells.every(pattern.hasMatch);
}
