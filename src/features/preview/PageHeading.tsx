import type { ReactNode } from "react";

export function PageHeading({
  title,
  context,
  action,
}: {
  title: string;
  context: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <p className="page-context">
          {context}
          <span className="sample-context-label"> · Sample data</span>
        </p>
        <h1>{title}</h1>
      </div>
      {action}
    </div>
  );
}
