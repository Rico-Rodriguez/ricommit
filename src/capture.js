// Capture-by-design (hardened Dec 18, 2026, after the UI/UX pass).
//
// The Dec 18 runs proved that collecting a lane's answer by reading a
// screen, relaying a clipboard, or scraping an app is not a capture
// route: sessions expire, clipboards are guarded, and answers sat
// finished inside apps for hours. So capture is part of the packet
// itself. Every lane is instructed, up front, to also write its full
// answer verbatim to a named file in a known folder. The host collects
// files. A lane whose surface cannot write the file must say so in its
// first line, so the failure is visible before the run, not after it.

export function captureFileFor(recipeId, stepId, round = 1) {
  // Round 2+ gets its own file (self-audit fix, round 4): rounds and
  // runs used to overwrite the same path, so a later round silently
  // destroyed the earlier round's captured answer. Round 1 keeps the
  // original name — it is the name plans have always shown the user.
  return round > 1 ? `ricommit-out/${recipeId}-${stepId}-r${round}.md` : `ricommit-out/${recipeId}-${stepId}.md`;
}

export function captureInstruction(file) {
  return `\n\nCAPTURE (required): also write your full answer, verbatim — including the CLAIMS block — to a file named ${file}, creating the folder if needed. If this surface cannot write files, begin your answer with the exact line "CAPTURE UNAVAILABLE:" followed by the reason, so the host knows the answer exists only in this conversation.`;
}
