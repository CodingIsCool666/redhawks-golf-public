import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type {
  CourseLibrary,
  CourseCursor,
} from "../../application/golf/repositories";
import { demoTeamId } from "../../application/identity/repository";
import type { Course, Tee } from "../../domain/golf/course";
import { CourseForm, TeeForm, courseError, segmentName } from "./courseForms";

type Editor =
  | { kind: "course"; id: string; current: Course | null }
  | { kind: "tee"; id: string; current: Tee | null; course: Course };

export function CourseWorkspace({
  uid,
  library,
}: {
  uid: string;
  library: CourseLibrary;
}) {
  const client = useQueryClient();
  const scope = ["course-library", demoTeamId, uid];
  const [selected, setSelected] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const courses = useInfiniteQuery({
    queryKey: [...scope, "courses"],
    queryFn: ({ pageParam }) => library.listCourses("all", pageParam),
    initialPageParam: null as CourseCursor | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const courseRows = courses.data?.pages.flatMap((page) => page.records) ?? [];
  const course =
    courseRows.find((item) => item.id === selected) ?? courseRows[0];
  const tees = useInfiniteQuery({
    queryKey: [...scope, "tees", course?.id],
    enabled: course !== undefined,
    queryFn: ({ pageParam }) => {
      if (!course) throw new Error("Choose a course.");
      return library.listTees(course.id, "all", pageParam);
    },
    initialPageParam: null as CourseCursor | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const teeRows = tees.data?.pages.flatMap((page) => page.records) ?? [];

  async function saved(text: string) {
    setEditor(null);
    setMessage(text);
    await client.invalidateQueries({ queryKey: scope });
  }

  async function toggle(item: Course | Tee) {
    setBusy(true);
    setFailure("");
    setMessage("");
    try {
      if ("segments" in item) {
        const { courseId, label, ratingCategory, segments } = item;
        await library.saveTee(
          uid,
          item.id,
          { courseId, label, ratingCategory, segments, active: !item.active },
          item.version,
        );
      } else {
        await library.saveCourse(
          uid,
          item.id,
          { name: item.name, active: !item.active },
          item.updatedAt,
        );
      }
      await saved(
        item.active
          ? "Archived. Saved rounds keep their original scorecards."
          : "Restored to the course picker.",
      );
    } catch (error) {
      setFailure(courseError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="page-heading">
        <h1>Course library</h1>
        {!editor && (
          <button
            className="button button-primary"
            type="button"
            onClick={() =>
              setEditor({
                kind: "course",
                id: crypto.randomUUID(),
                current: null,
              })
            }
          >
            New course
          </button>
        )}
      </header>
      {message && !editor && (
        <p className="access-result" role="status">
          {message}
        </p>
      )}
      {failure && (
        <p className="identity-error access-result" role="alert">
          {failure}
        </p>
      )}
      <div
        className="course-workspace"
        data-editing={editor ? "true" : undefined}
      >
        <nav className="course-directory" aria-label="Courses">
          {courses.isPending && <p role="status">Loading courses…</p>}
          {courses.isError && (
            <p role="alert">
              Courses couldn’t be loaded.{" "}
              <button
                className="text-link"
                onClick={() => void courses.refetch()}
              >
                Try again
              </button>
            </p>
          )}
          {courses.data?.pages.some((page) => page.invalidCount > 0) && (
            <p role="alert">Some course records need review.</p>
          )}
          {!courses.isPending &&
            !courses.isError &&
            courseRows.length === 0 && (
              <p className="muted">No courses have been added.</p>
            )}
          <ul>
            {courseRows.map((item) => (
              <li key={item.id}>
                <button
                  className="course-choice"
                  aria-current={item.id === course?.id ? "true" : undefined}
                  onClick={() => {
                    setSelected(item.id);
                    setEditor(null);
                    setMessage("");
                  }}
                >
                  <span>{item.name}</span>
                  {!item.active && <small>Archived</small>}
                </button>
              </li>
            ))}
          </ul>
          {courses.hasNextPage && (
            <button
              className="text-link"
              disabled={courses.isFetchingNextPage}
              onClick={() => void courses.fetchNextPage()}
            >
              Load more courses
            </button>
          )}
        </nav>
        <div className="course-detail">
          {editor?.kind === "course" && (
            <CourseForm
              key={editor.id}
              course={editor.current}
              cancel={() => setEditor(null)}
              save={async (input) => {
                await library.saveCourse(
                  uid,
                  editor.id,
                  input,
                  editor.current?.updatedAt ?? null,
                );
                setSelected(editor.id);
                await saved("Course saved.");
              }}
            />
          )}
          {editor?.kind === "tee" && (
            <TeeForm
              key={editor.id}
              course={editor.course}
              tee={editor.current}
              cancel={() => setEditor(null)}
              save={async (input) => {
                await library.saveTee(
                  uid,
                  editor.id,
                  input,
                  editor.current?.version ?? null,
                );
                await saved("Tee saved.");
              }}
            />
          )}
          {!editor && course && (
            <section aria-labelledby="course-detail-title">
              <div className="course-detail-heading">
                <div>
                  <h2 id="course-detail-title">{course.name}</h2>
                  {!course.active && <p className="muted">Archived</p>}
                </div>
                <div className="course-actions">
                  <button
                    className="button button-secondary"
                    onClick={() =>
                      setEditor({
                        kind: "course",
                        id: course.id,
                        current: course,
                      })
                    }
                  >
                    Edit course
                  </button>
                  <button
                    className="button button-secondary"
                    disabled={busy}
                    onClick={() => void toggle(course)}
                  >
                    {course.active ? "Archive course" : "Restore course"}
                  </button>
                </div>
              </div>
              <div className="course-detail-heading course-tee-heading">
                <h3>Tees</h3>
                {course.active && (
                  <button
                    className="button button-secondary"
                    onClick={() =>
                      setEditor({
                        kind: "tee",
                        id: crypto.randomUUID(),
                        current: null,
                        course,
                      })
                    }
                  >
                    Add tee
                  </button>
                )}
              </div>
              {tees.isPending && <p role="status">Loading tees…</p>}
              {tees.isError && (
                <p role="alert">
                  Tees couldn’t be loaded.{" "}
                  <button
                    className="text-link"
                    onClick={() => void tees.refetch()}
                  >
                    Try again
                  </button>
                </p>
              )}
              {tees.data?.pages.some((page) => page.invalidCount > 0) && (
                <p role="alert">Some tee records need review.</p>
              )}
              {!tees.isPending && !tees.isError && teeRows.length === 0 && (
                <p className="muted">
                  Add a tee with the segments your players use.
                </p>
              )}
              <ul className="course-tee-list">
                {teeRows.map((tee) => (
                  <li
                    key={tee.id}
                    className="course-detail-heading course-tee-row"
                  >
                    <div>
                      <h4>{tee.label}</h4>
                      <p className="muted">
                        {Object.keys(tee.segments).map(segmentName).join(" · ")}
                        {tee.active ? "" : " · Archived"}
                      </p>
                    </div>
                    {course.active && (
                      <div className="course-actions">
                        <button
                          className="button button-secondary"
                          aria-label={"Edit " + tee.label}
                          onClick={() =>
                            setEditor({
                              kind: "tee",
                              id: tee.id,
                              current: tee,
                              course,
                            })
                          }
                        >
                          Edit
                        </button>
                        <button
                          className="text-link"
                          disabled={busy}
                          aria-label={
                            (tee.active ? "Archive " : "Restore ") + tee.label
                          }
                          onClick={() => void toggle(tee)}
                        >
                          {tee.active ? "Archive" : "Restore"}
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {tees.hasNextPage && (
                <button
                  className="text-link"
                  disabled={tees.isFetchingNextPage}
                  onClick={() => void tees.fetchNextPage()}
                >
                  Load more tees
                </button>
              )}
            </section>
          )}
          {!editor && !course && !courses.isPending && !courses.isError && (
            <p className="muted">
              Create a course to set up the tees and holes played.
            </p>
          )}
        </div>
      </div>
    </>
  );
}
