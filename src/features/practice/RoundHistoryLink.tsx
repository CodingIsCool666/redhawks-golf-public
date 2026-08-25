import { ArrowLeft } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { documentIdSchema } from "../../domain/golf/values";
import type { ActiveRound } from "../../domain/golf/round";

export type HistoryFilter = {
  kind: ActiveRound["kind"] | "all";
  season: string;
};

export function readHistoryFilter(params: URLSearchParams): HistoryFilter {
  const kind = params.get("type");
  const season = documentIdSchema.safeParse(params.get("season"));
  return {
    kind:
      kind === "practice" || kind === "tournament" || kind === "qualifier"
        ? kind
        : "all",
    season: season.success ? season.data : "",
  };
}

export function historySearch({ kind, season }: HistoryFilter) {
  const params = new URLSearchParams();
  if (kind !== "all") params.set("type", kind);
  if (season) params.set("season", season);
  return params.size ? "?" + params.toString() : "";
}

export function RoundHistoryLink({ label = "Rounds" }: { label?: string }) {
  const [params] = useSearchParams();
  return (
    <Link
      className="entry-back"
      to={"/player/rounds" + historySearch(readHistoryFilter(params))}
    >
      <ArrowLeft size={17} aria-hidden="true" /> {label}
    </Link>
  );
}
