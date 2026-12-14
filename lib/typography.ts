const joinsForward = new Set(Array.from("بتثجحخسشصضطظعغفقكلمنهيئ"));
const arabicLetters = new Set(Array.from("ابتثجحخدذرزسشصضطظعغفقكلمنهويىةءأإآؤئ"));
const segmenter = new Intl.Segmenter("ar", { granularity: "grapheme" });

export function kashida(text: string, length = 3): string {
  return text.split("\n").map((line) => {
    if (line.includes("ـ")) return line;
    const letters = Array.from(segmenter.segment(line), ({ segment }) => segment);
    for (let i = letters.length - 2; i >= 1; i--) {
      const current = Array.from(letters[i])[0];
      const next = Array.from(letters[i + 1])[0];
      if (!joinsForward.has(current) || letters[i - 1] === " " || !arabicLetters.has(next)) continue;
      if (current === "ل" && "اأإآ".includes(next)) continue;
      letters.splice(i + 1, 0, "ـ".repeat(length));
      break;
    }
    return letters.join("");
  }).join("\n");
}
