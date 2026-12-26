// Compare both delimiters independently of the parser's containment check.
export function preservesLiteral(before, after, delta) {
  return after != null && after.getStart() === before.getStart() && after.end === before.end + delta;
}

// Verify the reconstruction independently of the code that builds it.
export function addendumError(original, content, heading, addendum) {
  if (!content.startsWith(original)) return "would not preserve the original prose byte-for-byte";
  if (content.slice(original.length) !== `\n\n${heading}\n\n${addendum}\n`) return "appended unexpected content";
}
