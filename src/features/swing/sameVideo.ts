// Compare in bounded chunks, without retaining a fingerprint or using filenames.
export async function sameVideo(a: Blob, b: Blob, signal: AbortSignal) {
  if (a.size !== b.size || !a.size) return false;
  const chunk = 1024 * 1024;
  try {
    for (let start = 0; start < a.size; start += chunk) {
      if (signal.aborted) return false;
      const [left, right] = await Promise.all([
        a.slice(start, start + chunk).arrayBuffer(),
        b.slice(start, start + chunk).arrayBuffer(),
      ]);
      const x = new Uint8Array(left);
      const y = new Uint8Array(right);
      if (x.length !== y.length) return false;
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    }
    return !signal.aborted;
  } catch {
    // A revoked file handle must never cause us to reuse another clip's marks.
    return false;
  }
}
