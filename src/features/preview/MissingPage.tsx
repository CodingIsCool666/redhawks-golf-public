import { ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";

export function MissingPage({
  title = "Page unavailable",
  message = "This page isn’t part of the Redhawks Golf preview.",
  to = "/preview/player/home",
  label = "Go to player home",
}: {
  title?: string;
  message?: string;
  to?: string;
  label?: string;
}) {
  return (
    <section className="standalone-status">
      <h1>{title}</h1>
      <p>{message}</p>
      <Link className="button button-primary" to={to}>
        <ArrowLeft size={17} aria-hidden="true" />
        {label}
      </Link>
    </section>
  );
}
