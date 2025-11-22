import type { ReactNode } from "react";
import { Link } from "react-router-dom";

export function IdentityFrame({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="identity-frame" id="main-content">
      <Link className="brand" to="/">
        <img src="/icons/icon-192.png" width="40" height="40" alt="" />
        <span>Redhawks Golf</span>
      </Link>
      <section className="panel identity-panel">
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  );
}
