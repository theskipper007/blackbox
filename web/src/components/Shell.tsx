import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";

export const REPO = "https://github.com/theskipper007/blackbox";

export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="7" fill="var(--signal)" />
      <rect x="8" y="9" width="16" height="14" rx="2.5" fill="#1d1b17" />
      <path d="M11 16h3l1.5-3 2 6 1.5-3h2" fill="none" stroke="var(--signal)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function useTheme(): [string, () => void] {
  const [theme, set] = useState(() => document.documentElement.dataset.theme ?? "light");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return [
    theme,
    () => {
      const next = theme === "dark" ? "light" : "dark";
      try {
        localStorage.setItem("bb-theme", next);
      } catch {
        /* private mode */
      }
      set(next);
    },
  ];
}

const NAV = [
  { to: "/demo", label: "Live demo" },
  { to: "/runs", label: "Runs" },
  { to: "/query", label: "Query" },
  { to: "/docs", label: "Docs" },
];

export function Shell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const [theme, toggle] = useTheme();
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-sheet focus:p-3">
        Skip to content
      </a>
      <header className="no-print sticky top-0 z-30 border-b border-rule bg-paper/95 backdrop-blur">
        <div className={`mx-auto flex h-16 items-center gap-1 px-3 sm:gap-6 sm:px-8 ${wide ? "max-w-[1440px]" : "max-w-[1216px]"}`}>
          <Link to="/" className="flex h-11 shrink-0 items-center gap-2.5 rounded-md font-serif text-xl font-semibold transition-colors hover:bg-well" aria-label="Blackbox home">
            <Mark />
            <span className="hidden sm:inline">Blackbox</span>
          </Link>
          <nav aria-label="Main" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto sm:gap-1">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                className={({ isActive }) =>
                  `flex h-11 shrink-0 items-center border-b-2 px-2 text-[0.9375rem] font-medium transition-colors sm:px-3 ${
                    isActive ? "border-signal text-ink" : "border-transparent text-ink-2 hover:text-ink"
                  }`
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <button
            type="button"
            onClick={toggle}
            className="flex h-11 w-10 shrink-0 items-center justify-center rounded-md text-ink-2 transition-colors hover:bg-well hover:text-ink"
            aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
          >
            {theme === "dark" ? (
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden><circle cx="9" cy="9" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M9 1.5v2M9 14.5v2M1.5 9h2M14.5 9h2M3.7 3.7l1.4 1.4M12.9 12.9l1.4 1.4M3.7 14.3l1.4-1.4M12.9 5.1l1.4-1.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden><path d="M15 10.6A6.5 6.5 0 0 1 7.4 3a6.5 6.5 0 1 0 7.6 7.6Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
            )}
          </button>
        </div>
      </header>
      <main id="main" className="flex-1">{children}</main>
      <Footer wide={wide} />
    </div>
  );
}

function Footer({ wide }: { wide: boolean }) {
  return (
    <footer className="no-print border-t border-rule">
      <div className={`mx-auto flex flex-col gap-4 px-4 py-8 text-sm text-ink-2 sm:flex-row sm:items-center sm:justify-between sm:px-8 ${wide ? "max-w-[1440px]" : "max-w-[1216px]"}`}>
        <p>Blackbox v1 · MIT licence · Built by Arun M V</p>
        <ul className="flex flex-wrap gap-x-5">
          <li><a className="inline-flex h-11 items-center hover:text-ink" href={REPO}>Source on GitHub</a></li>
          <li><a className="inline-flex h-11 items-center hover:text-ink" href="/api/docs">API reference</a></li>
          <li><a className="inline-flex h-11 items-center hover:text-ink" href="https://arun-mv.com">arun-mv.com</a></li>
          <li><a className="inline-flex h-11 items-center hover:text-ink" href="https://trialswithai.com">trialswithai.com</a></li>
        </ul>
      </div>
    </footer>
  );
}
