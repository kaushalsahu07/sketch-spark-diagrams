import "./not-found.css";
import { useLocation } from "react-router-dom";
import { useEffect } from "react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname
    );
  }, [location.pathname]);

  return (
    <main className="not-found">
      <div className="not-found-card">
        <svg width="40" height="40" viewBox="0 0 32 32" aria-hidden="true">
          <rect width="32" height="32" rx="10" fill="var(--brand-btn)" />
          <path d="m6 22 5-11 3 10 5-13 3 13 4-7" stroke="var(--brand-ink)" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" fill="none" />
          <circle cx="25" cy="7" r="2.2" fill="var(--star-fill)" />
        </svg>
        <h1>404</h1>
        <p>This page does not exist or may have moved.</p>
        <a href="/">Return to workspace</a>
      </div>
    </main>
  );
};

export default NotFound;
