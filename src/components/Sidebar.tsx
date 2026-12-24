import type { ReactNode } from "react";

export type PageId = "overview" | "checks" | "data" | "lab";

export const PAGES: { id: PageId; name: string; icon: ReactNode }[] = [
  {
    id: "overview",
    name: "Overview",
    icon: <path d="M3 3h6v8H3zM11 3h6v4h-6zM11 9h6v8h-6zM3 13h6v4H3z" />,
  },
  { id: "checks", name: "Checks", icon: <path d="m3 5 1.5 1.5L7 4M3 11l1.5 1.5L7 10M3 17l1.5 1.5L7 16M10 5h7M10 11h7M10 17h7" /> },
  {
    id: "data",
    name: "Signed data",
    icon: <path d="M7 3C4 3 6 9 3 10c3 1 1 7 4 7M13 3c3 0 1 6 4 7-3 1-1 7-4 7M10 7.5v.01M10 12.5v.01" />,
  },
  { id: "lab", name: "Tampering lab", icon: <path d="M8 3h4M9 3v5l-5 8a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l-5-8V3M6.5 13h7" /> },
];

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function Sidebar({ page }: { page: PageId }) {
  return (
    <div className="sidebar">
      <a className="brand" href="#overview">
        <svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <ellipse cx="16" cy="10" rx="13" ry="5" />
          <path d="M3 10v11c0 2.8 5.8 5 13 5s13-2.2 13-5V10" />
          <path d="M9 18.5v.01M9 22.5v.01M16 20v.01M23 18.5v.01M23 22.5v.01" strokeWidth="3" strokeLinecap="round" />
        </svg>
        <span>TAPProof</span>
      </a>
      <nav aria-label="Pages">
        <ul>
          {PAGES.map(({ id, name, icon }) => (
            <li key={id}>
              <a href={`#${id}`} aria-current={page === id ? "page" : undefined}>
                <Icon>{icon}</Icon>
                <span>{name}</span>
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="sidebar-foot">
        <p>Checks run in your browser. Nothing you paste leaves this page.</p>
        <a href="https://github.com/minhajsharif/TapProof">Source code</a>
      </div>
    </div>
  );
}
