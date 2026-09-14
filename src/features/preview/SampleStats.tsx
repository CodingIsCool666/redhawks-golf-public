import { useSearchParams } from "react-router-dom";
import { LengthFilter } from "../practice/RoundStats";
import { ScoringMeasures } from "../practice/ScoringMeasures";
import { PageHeading } from "./PageHeading";
import { sampleSeason } from "./sampleData";
import { sampleLibraryPath } from "./samplePractice";
import { samplePracticeMetrics } from "./sampleScoring";

export default function SampleStats() {
  const [params, setParams] = useSearchParams();
  const length = params.get("holes") === "18" ? 18 : 9;
  return (
    <div className="player-content">
      <PageHeading title="My stats" context={sampleSeason + " · Practice"} />
      <section className="stats-workspace" aria-label="Round stats">
        <LengthFilter
          length={length}
          setLength={(holes) =>
            setParams({ holes: String(holes) }, { replace: true })
          }
        />
        <ScoringMeasures
          metrics={samplePracticeMetrics(length)}
          length={length}
          drills={{ libraryPath: sampleLibraryPath }}
        />
      </section>
    </div>
  );
}
