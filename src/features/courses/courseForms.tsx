import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ZodError } from "zod";
import { GolfRepositoryError } from "../../application/golf/repositories";
import {
  courseInputSchema,
  maxTeeSegments,
  segmentSchema,
  standardSegments,
  teeInputSchema,
} from "../../domain/golf/course";
import type {
  Course,
  CourseInput,
  Segment,
  Tee,
  TeeInput,
} from "../../domain/golf/course";
import { holeKey } from "../../domain/golf/values";

const segmentNames = {
  full18: "Full 18",
  front9: "Front nine",
  back9: "Back nine",
};
type StandardSegment = keyof typeof segmentNames;
export function segmentName(key: string) {
  return (
    Object.entries(segmentNames).find(([name]) => key === name)?.[1] ??
    key.replaceAll("-", " ")
  );
}

export function courseError(error: unknown) {
  if (error instanceof GolfRepositoryError) return error.message;
  if (error instanceof ZodError)
    return error.issues[0]?.message ?? "Check the course details.";
  return "The changes couldn’t be saved. Check your connection and try again.";
}

export function CourseForm({
  course,
  save,
  cancel,
}: {
  course: Course | null;
  save: (input: CourseInput) => Promise<void>;
  cancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await save(
        courseInputSchema.parse({
          name: String(data.get("name") ?? "").trim(),
          active: course?.active ?? true,
        }),
      );
    } catch (failure) {
      setError(courseError(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="course-editor" aria-labelledby="course-form-title">
      <h2 id="course-form-title" ref={heading} tabIndex={-1}>
        {course ? "Edit course" : "New course"}
      </h2>
      <form className="identity-form" onSubmit={(event) => void submit(event)}>
        <label>
          Course name
          <input
            name="name"
            required
            maxLength={120}
            defaultValue={course?.name ?? ""}
          />
        </label>
        {error && (
          <p className="identity-error" role="alert">
            {error}
          </p>
        )}
        <div className="course-actions">
          <button className="button button-primary" disabled={busy}>
            {busy ? "Saving…" : "Save course"}
          </button>
          <button
            className="button button-secondary"
            type="button"
            onClick={cancel}
            disabled={busy}
          >
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}

type SegmentEdit = {
  key: string;
  holes: string;
  pars: string;
  rating: string;
  slope: string;
  source: string;
};

function segmentEdit(key: string, previous?: Segment): SegmentEdit {
  const standard = Object.entries(standardSegments).find(
    ([name]) => name === key,
  )?.[1];
  const numbers = previous?.holeNumbers ?? standard ?? [];
  return {
    key,
    holes: numbers.join(" "),
    pars: previous?.pars
      ? numbers.map((hole) => previous.pars?.[holeKey(hole)]).join(" ")
      : "",
    rating:
      previous?.courseRatingTenths != null
        ? String(previous.courseRatingTenths / 10)
        : "",
    slope: previous?.slopeRating != null ? String(previous.slopeRating) : "",
    source: previous?.ratingSourceLabel ?? "",
  };
}

function numbersFrom(text: string) {
  const items = text.trim().split(/[ ,]+/);
  if (!items.every((item) => /^\d{1,2}$/.test(item))) return [];
  return items.map(Number);
}

function parseEditedSegment(input: SegmentEdit, category: string | null) {
  const holeNumbers = numbersFrom(input.holes);
  const pars = numbersFrom(input.pars);
  if (
    (holeNumbers.length !== 9 && holeNumbers.length !== 18) ||
    holeNumbers.some((hole) => hole < 1 || hole > 18) ||
    pars.length !== holeNumbers.length ||
    pars.some((par) => par < 2 || par > 7)
  ) {
    throw new GolfRepositoryError(
      "invalid-record",
      "Enter the played holes and one par from 2 to 7 for each hole.",
    );
  }
  const rating = input.rating.trim();
  if (rating && !/^\d{1,3}(\.\d)?$/.test(rating)) {
    throw new GolfRepositoryError(
      "invalid-record",
      "Enter a course rating with at most one decimal place.",
    );
  }
  const slope = input.slope.trim();
  if (slope && !/^\d{2,3}$/.test(slope)) {
    throw new GolfRepositoryError(
      "invalid-record",
      "Enter a whole-number slope rating from 55 to 155.",
    );
  }
  return segmentSchema.parse({
    holeNumbers,
    length: holeNumbers.length,
    pars: Object.fromEntries(
      holeNumbers.map((hole, index) => [holeKey(hole), pars[index]]),
    ),
    parTotal: pars.reduce((sum, par) => sum + par, 0),
    courseRatingTenths: rating ? Math.round(Number(rating) * 10) : null,
    slopeRating: slope ? Number(slope) : null,
    ratingCategory: category,
    ratingSourceLabel: input.source.trim() || null,
  });
}

export function TeeForm({
  course,
  tee,
  save,
  cancel,
}: {
  course: Course;
  tee: Tee | null;
  save: (input: TeeInput) => Promise<void>;
  cancel: () => void;
}) {
  const [segments, setSegments] = useState(() =>
    tee
      ? Object.entries(tee.segments).map(([key, segment]) =>
          segmentEdit(key, segment),
        )
      : [segmentEdit("full18")],
  );
  const [choice, setChoice] = useState<StandardSegment | "alternate">("back9");
  const [nextAlternate, setNextAlternate] = useState(() => {
    const used = Object.keys(tee?.segments ?? {}).map((key) =>
      Number(key.match(/^alternate-([0-9]+)$/)?.[1] ?? 0),
    );
    return Math.max(0, ...used) + 1;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const choices = (Object.keys(segmentNames) as StandardSegment[]).filter(
    (key) => !segments.some((segment) => segment.key === key),
  );

  function addSegment() {
    const selected =
      choice === "alternate" || choices.includes(choice)
        ? choice
        : (choices[0] ?? "alternate");
    const key =
      selected === "alternate" ? "alternate-" + nextAlternate : selected;
    const added = segmentEdit(key);
    const full = segments.find((segment) => segment.key === "full18");
    const fullPars = numbersFrom(full?.pars ?? "");
    if (fullPars.length === 18 && (key === "front9" || key === "back9")) {
      added.pars = fullPars
        .slice(key === "front9" ? 0 : 9, key === "front9" ? 9 : 18)
        .join(" ");
    }
    setSegments((items) => [...items, added]);
    if (selected === "alternate") setNextAlternate((number) => number + 1);
  }

  function updateSegment(
    key: string,
    field: Exclude<keyof SegmentEdit, "key">,
    value: string,
  ) {
    setSegments((items) =>
      items.map((item) =>
        item.key === key ? { ...item, [field]: value } : item,
      ),
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    const data = new FormData(event.currentTarget);
    const ratingCategory =
      String(data.get("ratingCategory") ?? "").trim() || null;
    try {
      const playedSegments = segments.map((segment) => {
        const stored = tee?.segments[segment.key];
        const category =
          stored && stored.ratingCategory !== tee?.ratingCategory
            ? stored.ratingCategory
            : ratingCategory;
        return [segment.key, parseEditedSegment(segment, category)];
      });
      await save(
        teeInputSchema.parse({
          courseId: course.id,
          label: String(data.get("label") ?? "").trim(),
          ratingCategory,
          active: tee?.active ?? true,
          segments: Object.fromEntries(playedSegments),
        }),
      );
    } catch (failure) {
      setError(courseError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="course-editor" aria-labelledby="tee-form-title">
      <h2 id="tee-form-title" ref={heading} tabIndex={-1}>
        {tee ? "Edit tee" : "New tee"}
      </h2>
      <form className="identity-form" onSubmit={(event) => void submit(event)}>
        <div className="course-input-row">
          <label>
            Tee label
            <input
              name="label"
              required
              maxLength={80}
              defaultValue={tee?.label ?? ""}
            />
          </label>
          <label>
            Rating category
            <input
              name="ratingCategory"
              maxLength={60}
              defaultValue={tee?.ratingCategory ?? ""}
            />
          </label>
        </div>
        {segments.map((segment) => (
          <fieldset className="segment-editor" key={segment.key}>
            <legend>{segmentName(segment.key)}</legend>
            {segment.key in standardSegments ? (
              <p className="muted">
                Holes {segment.holes.split(" ").at(0)}–
                {segment.holes.split(" ").at(-1)}
              </p>
            ) : (
              <label>
                Hole numbers in playing order
                <input
                  required
                  inputMode="text"
                  value={segment.holes}
                  onChange={(event) =>
                    updateSegment(segment.key, "holes", event.target.value)
                  }
                />
              </label>
            )}
            <label>
              Pars in hole order
              <input
                required
                inputMode="text"
                aria-describedby={"par-hint-" + segment.key}
                value={segment.pars}
                onChange={(event) =>
                  updateSegment(segment.key, "pars", event.target.value)
                }
              />
            </label>
            <p
              id={"par-hint-" + segment.key}
              className="muted course-input-hint"
            >
              Separate pars with spaces or commas.
            </p>
            <div className="course-input-row">
              <label>
                Course rating
                <input
                  inputMode="decimal"
                  value={segment.rating}
                  onChange={(event) =>
                    updateSegment(segment.key, "rating", event.target.value)
                  }
                />
              </label>
              <label>
                Slope rating
                <input
                  inputMode="numeric"
                  value={segment.slope}
                  onChange={(event) =>
                    updateSegment(segment.key, "slope", event.target.value)
                  }
                />
              </label>
            </div>
            <label>
              Rating source
              <input
                maxLength={120}
                value={segment.source}
                onChange={(event) =>
                  updateSegment(segment.key, "source", event.target.value)
                }
              />
            </label>
            {segments.length > 1 && (
              <button
                className="text-link"
                type="button"
                onClick={() =>
                  setSegments((items) =>
                    items.filter((item) => item.key !== segment.key),
                  )
                }
              >
                Remove {segmentName(segment.key)}
              </button>
            )}
          </fieldset>
        ))}
        {segments.length < maxTeeSegments && (
          <div className="course-segment-actions">
            <label>
              Segment
              <select
                value={
                  choice === "alternate" || choices.includes(choice)
                    ? choice
                    : (choices[0] ?? "alternate")
                }
                onChange={(event) => {
                  const value = event.target.value;
                  setChoice(
                    choices.find((key) => key === value) ?? "alternate",
                  );
                }}
              >
                {choices.map((key) => (
                  <option key={key} value={key}>
                    {segmentName(key)}
                  </option>
                ))}
                <option value="alternate">Alternate hole order</option>
              </select>
            </label>
            <button
              className="button button-secondary"
              type="button"
              onClick={addSegment}
            >
              Add segment
            </button>
          </div>
        )}
        {error && (
          <p className="identity-error" role="alert">
            {error}
          </p>
        )}
        <div className="course-actions">
          <button className="button button-primary" disabled={busy}>
            {busy ? "Saving…" : "Save tee"}
          </button>
          <button
            className="button button-secondary"
            type="button"
            onClick={cancel}
            disabled={busy}
          >
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}
