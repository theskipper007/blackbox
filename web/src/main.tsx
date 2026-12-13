import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Route, Routes, useLocation } from "react-router-dom";
import "./index.css";
import { Shell } from "./components/Shell";
import { Demo } from "./pages/Demo";
import { Docs } from "./pages/Docs";
import { Evidence } from "./pages/Evidence";
import { Landing } from "./pages/Landing";
import { Query } from "./pages/Query";
import { RunPage, Runs } from "./pages/Runs";

const TITLES: [RegExp, string][] = [
  [/^\/demo/, "Live demo"],
  [/^\/runs\/[^/]+\/evidence/, "Evidence pack"],
  [/^\/runs\/./, "Run"],
  [/^\/runs/, "Runs"],
  [/^\/query/, "Query"],
  [/^\/docs/, "Docs"],
];

function RouteEffects() {
  const { pathname } = useLocation();
  useEffect(() => {
    const t = TITLES.find(([re]) => re.test(pathname))?.[1];
    if (t) document.title = `${t} · Blackbox`;
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function NotFound() {
  return (
    <div className="mx-auto max-w-[1216px] px-4 py-24 sm:px-8">
      <h1 className="font-serif text-[2.5rem] font-semibold">Nothing recorded here</h1>
      <p className="mt-3 text-ink-2">This address isn't part of Blackbox.</p>
      <Link to="/" className="btn btn-primary mt-6">Go to the home page</Link>
    </div>
  );
}

function App() {
  return (
    <>
      <RouteEffects />
      <Routes>
        <Route path="/" element={<Shell><Landing /></Shell>} />
        <Route path="/demo" element={<Shell wide><Demo /></Shell>} />
        <Route path="/runs" element={<Shell><Runs /></Shell>} />
        <Route path="/runs/:runId" element={<Shell wide><RunPage /></Shell>} />
        <Route path="/runs/:runId/evidence" element={<Shell><Evidence /></Shell>} />
        <Route path="/query" element={<Shell><Query /></Shell>} />
        <Route path="/docs" element={<Shell><Docs /></Shell>} />
        <Route path="*" element={<Shell><NotFound /></Shell>} />
      </Routes>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
