import { ArrowLeft, ArrowRight } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import type { RoundDraft } from "../../domain/golf/draft";
import { draftHoleSchema } from "../../domain/golf/round";
import { holeKey } from "../../domain/golf/values";

type DetailedDraft = Extract<RoundDraft["draftDetail"], { mode: "detailed" }>;

function optionalNumber(data: FormData, name: string) {
  const raw = data.get(name);
  return typeof raw === "string" && raw !== "" ? Number(raw) : null;
}

export function DetailedScore({
  draft,
  initial,
  save,
  review,
}: {
  draft: RoundDraft;
  initial: DetailedDraft;
  save: (detail: DetailedDraft) => Promise<void>;
  review: () => void;
}) {
  const snapshot = draft.courseSnapshot;
  const [position, setPosition] = useState(() =>
    Math.max(
      0,
      snapshot.holeNumbers.findIndex(
        (number) => initial.holes[holeKey(number)]?.strokes == null,
      ),
    ),
  );
  const [holes, setHoles] = useState(initial.holes);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const current = snapshot.holeNumbers[position];
  if (current === undefined)
    return <p role="alert">This scorecard has no played holes.</p>;
  const key = holeKey(current);
  const stored = holes[key];
  const par = snapshot.pars?.[key];
  const filled = Object.values(holes).filter(
    (hole) => hole.strokes !== null,
  ).length;
  const last = position + 1 === snapshot.length;

  async function store(form: HTMLFormElement, requireScore: boolean) {
    const data = new FormData(form);
    const green = data.get("gir");
    const read = draftHoleSchema.safeParse({
      strokes: optionalNumber(data, "strokes"),
      putts: optionalNumber(data, "putts"),
      fairway: par === 3 ? "na" : data.get("fairway"),
      gir: green === "hit" ? true : green === "miss" ? false : null,
      penaltyStrokes: optionalNumber(data, "penaltyStrokes"),
    });
    if (!read.success || (requireScore && read.data.strokes === null)) {
      setError("Enter valid strokes and check any optional stats.");
      return false;
    }
    const { strokes, putts, penaltyStrokes } = read.data;
    if (
      requireScore &&
      strokes !== null &&
      ((putts ?? 0) + (penaltyStrokes ?? 0) > strokes ||
        (penaltyStrokes ?? 0) >= strokes)
    ) {
      setError("Putts and penalties must fit within the hole score.");
      return false;
    }
    const updated = { ...holes, [key]: read.data };
    await save({ mode: "detailed", holes: updated });
    setHoles(updated);
    setError("");
    return true;
  }

  async function next(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      if (!(await store(event.currentTarget, true))) return;
      if (last) review();
      else setPosition((index) => index + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="entry-form detailed-score"
      key={current}
      onSubmit={(event) =>
        void next(event).catch(() => {
          /* The draft error is displayed above the form. */
        })
      }
      onBlur={(event) => {
        if (
          event.target instanceof HTMLInputElement ||
          event.target instanceof HTMLSelectElement
        ) {
          void store(event.currentTarget, false).catch(() => {
            /* The draft error is displayed above the form. */
          });
        }
      }}
    >
      <div className="hole-heading">
        <div>
          <h2>Hole {current}</h2>
          {par && <p className="entry-hint">Par {par}</p>}
        </div>
        <div className="hole-progress">
          <span>
            {filled} of {snapshot.length} scored
          </span>
          <progress
            value={filled}
            max={snapshot.length}
            aria-label="Holes scored"
          />
        </div>
      </div>
      <div className="entry-fields detail-fields">
        <label>
          Strokes
          <input
            type="number"
            name="strokes"
            min={1}
            max={100}
            inputMode="numeric"
            required
            defaultValue={stored?.strokes ?? ""}
          />
        </label>
        <label>
          Putts
          <input
            type="number"
            name="putts"
            min={0}
            max={100}
            inputMode="numeric"
            defaultValue={stored?.putts ?? ""}
          />
        </label>
        {par === 3 ? (
          <div className="entry-hint hole-na">Fairway is N/A on par 3.</div>
        ) : (
          <label>
            Fairway
            <select name="fairway" defaultValue={stored?.fairway ?? "unknown"}>
              <option value="unknown">Unrecorded</option>
              <option value="hit">Hit</option>
              <option value="miss">Missed</option>
            </select>
          </label>
        )}
        <label>
          Green in regulation
          <select
            name="gir"
            defaultValue={
              stored?.gir == null ? "unknown" : stored.gir ? "hit" : "miss"
            }
          >
            <option value="unknown">Unrecorded</option>
            <option value="hit">Hit</option>
            <option value="miss">Missed</option>
          </select>
        </label>
        <label>
          Penalty strokes
          <input
            type="number"
            name="penaltyStrokes"
            min={0}
            max={99}
            inputMode="numeric"
            defaultValue={stored?.penaltyStrokes ?? ""}
          />
        </label>
      </div>
      {error && (
        <p className="identity-error" role="alert">
          {error}
        </p>
      )}
      <div className="hole-actions">
        <button
          type="button"
          className="button button-secondary"
          disabled={position === 0 || busy}
          onClick={(event) => {
            const form = event.currentTarget.form;
            if (!form) return;
            setBusy(true);
            void store(form, false)
              .then((saved) => {
                if (saved) {
                  setPosition((index) => index - 1);
                }
              })
              .catch(() => {
                /* The draft error is displayed above the form. */
              })
              .finally(() => setBusy(false));
          }}
        >
          <ArrowLeft size={17} aria-hidden="true" /> Previous
        </button>
        <button className="button button-primary" disabled={busy}>
          {busy ? "Saving…" : last ? "Review round" : "Next hole"}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}
