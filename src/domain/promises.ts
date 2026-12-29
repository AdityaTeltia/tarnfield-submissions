/** Sentences in a message to a broker that could be read as promising cover, a price, a decision or a date. Shown to the person before they send. */
export function promises(text: string): string[] {
  const sentences = text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  return sentences.filter((s) => {
    // "We need this before we can quote" sets a condition. It promises nothing.
    const t = s.replace(/\bbefore we (can|will|are able to)\b[^.,;]*/gi, '');
    return /\b(we|you)(['’](ll|re)| (will|can|are|aim|expect|hope|plan|intend))\b.*\b(quot(e|ing)|offer|issue|bind|cover(ed)?|terms|options|decision|pric(e|ing)|approv(e|al)|move forward|go ahead|proceed)\b/i.test(t)
      || /\bwe (bind|issue|insure)\b/i.test(t)
      || /\b(sufficient|enough) for us to (quote|offer|proceed)\b/i.test(t);
  });
}
