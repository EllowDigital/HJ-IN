import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";

export function StaffAuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="staff-auth">
      <section>
        <Link to="/" className="auth-brand">
          <span className="brand-mark" aria-hidden>
            HJ
          </span>
          <span>
            Hindustan Janmat<small>Editorial workspace</small>
          </span>
        </Link>
        {children}
      </section>
    </main>
  );
}
