import { ArrowLeft, ArrowRight, ChevronDown } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import "./tourGuide.css";

// Static reference from PropGolf. See docs/DESIGN_REFERENCE.md for the three
// samples, definitions and differences from the supplied screenshots.
const putts = [
  // Nearest foot, percentage made
  [2, 99.8],
  [3, 99.1],
  [5, 90.6],
  [6, 77.7],
  [8, 52.2],
  [10, 39.5],
  [12, 31.4],
  [14, 25.2],
  [20, 14.3],
] as const;
const wedges = [
  // Starting yards, mean feet left from fairway and rough
  ["30–39", 11.2, 17.8],
  ["40–49", 13.9, 21.7],
  ["50–59", 15.9, 25.6],
  ["60–69", 16.8, 28.7],
  ["70–79", 17.3, 30.1],
  ["80–89", 17.7, 30.7],
  ["90–100", 18.8, 33.9],
] as const;
const fairwayApproaches = [
  [113, 22],
  [137, 24],
  [162, 29],
  [186, 36],
  [209, 46],
] as const;

export function TourGuide({
  practicePath,
  coach = false,
}: {
  practicePath: string;
  coach?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const approach = params.get("view") === "approach";
  return (
    <div className="tour-guide">
      <Link to={practicePath} className="back-link">
        <ArrowLeft size={17} aria-hidden="true" />
        {coach ? "Drill library" : "Practice"}
      </Link>
      <h1>PGA Tour stats</h1>
      <div role="group" aria-label="Shot type" className="tour-switch">
        <button
          type="button"
          aria-pressed={!approach}
          onClick={() => setParams({}, { replace: true })}
        >
          Putting
        </button>
        <button
          type="button"
          aria-pressed={approach}
          onClick={() => setParams({ view: "approach" }, { replace: true })}
        >
          Approach
        </button>
      </div>
      <div className="tour-layout">
        {approach ? <ApproachTable /> : <PuttingTable />}
        <div className="tour-context">
          {!coach && (
            <Link
              className="tour-library"
              to={
                practicePath +
                "/library?skill=" +
                (approach ? "approach" : "putting")
              }
            >
              {approach ? "Approach drills" : "Putting drills"}
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          )}
          <p>
            {coach
              ? "Use these averages for context when setting a drill target."
              : "Your coach sets your targets. Tour averages are here for context."}
          </p>
          <details key={approach ? "approach" : "putting"}>
            <summary>
              About the data <ChevronDown size={17} aria-hidden="true" />
            </summary>
            {approach ? (
              <>
                <p>
                  PropGolf studied 125,921 shots from 30–100 yards in 2021–26.
                  The averages include missed greens. Tee shots and bunker shots
                  are excluded.
                </p>
                <p>
                  Longer approaches use a separate study of 556,612 shots. Your
                  100-yard stat combines different lies and distances and uses
                  one approach per hole.
                </p>
              </>
            ) : (
              <p>
                PropGolf analyzed 1,034,466 putts across courses and seasons.
                These are selected distances rounded to the nearest foot. Miss
                rate is the remainder after makes.
              </p>
            )}
          </details>
          <small>Source · PropGolf, 2026</small>
        </div>
      </div>
    </div>
  );
}

function PuttingTable() {
  return (
    <section className="tour-data">
      <h2>Putting by distance</h2>
      <p>Distances rounded to the nearest foot.</p>
      <table aria-label="Putting by distance" className="tour-putts">
        <thead>
          <tr>
            <th scope="col">Putt</th>
            <th scope="col">Make</th>
            <th scope="col">Miss</th>
          </tr>
        </thead>
        <tbody>
          {putts.map(([feet, make]) => (
            <tr key={feet}>
              <th scope="row">{feet} ft</th>
              <td>
                <div className="tour-percent">
                  <span aria-hidden="true">
                    <span style={{ width: make + "%" }} />
                  </span>
                  <strong>{make.toFixed(1)}%</strong>
                </div>
              </td>
              <td>{(100 - make).toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function ApproachTable() {
  return (
    <section className="tour-data">
      <h2>Approach proximity</h2>
      <p>
        Average distance left to the hole after the shot, including missed
        greens.
      </p>
      <table aria-label="Average distance left to the hole">
        <thead>
          <tr>
            <th scope="col">From</th>
            <th scope="col">Fairway</th>
            <th scope="col">Rough</th>
          </tr>
        </thead>
        <tbody>
          {wedges.map(([yards, fairway, rough]) => (
            <tr key={yards}>
              <th scope="row">{yards} yd</th>
              <td>{fairway.toFixed(1)} ft</td>
              <td>{rough.toFixed(1)} ft</td>
            </tr>
          ))}
        </tbody>
      </table>
      <details>
        <summary>
          Longer fairway approaches <ChevronDown size={17} aria-hidden="true" />
        </summary>
        <p>
          Representative distances for second shots on par 4s and third shots on
          par 5s.
        </p>
        <table aria-label="Longer fairway approaches">
          <thead>
            <tr>
              <th scope="col">From</th>
              <th scope="col">Average left</th>
            </tr>
          </thead>
          <tbody>
            {fairwayApproaches.map(([yards, feet]) => (
              <tr key={yards}>
                <th scope="row">{yards} yd</th>
                <td>{feet} ft</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
