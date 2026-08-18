export function formatToPar(difference: number) {
  if (difference === 0) return "E";
  return difference > 0 ? "+" + difference : String(difference);
}

export function scoreToParLabel(gross: number, par: number | null) {
  if (par === null) return null;
  return gross === par ? "Even par" : formatToPar(gross - par) + " to par";
}

export function RoundScore({
  gross,
  par,
}: {
  gross: number;
  par: number | null;
}) {
  const relative = scoreToParLabel(gross, par);
  return (
    <span className="round-row-score">
      <span className="sr-only">
        {gross} strokes{relative && " " + relative}
      </span>
      <strong aria-hidden="true">{gross}</strong>
      {par !== null && (
        <small aria-hidden="true">{formatToPar(gross - par)}</small>
      )}
    </span>
  );
}
