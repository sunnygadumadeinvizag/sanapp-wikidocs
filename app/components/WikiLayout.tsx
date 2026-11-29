"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { TreeNav, type TreeNode } from "./TreeNav";

const COLLAPSED_KEY = "iipe.wiki.rail.collapsed";
const WIDTH_KEY = "iipe.wiki.rail.width";
const DEFAULT_WIDTH = 260;
const MIN_WIDTH = 180;
const MAX_WIDTH = 520;

function clamp(v: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, v));
}

export function WikiLayout({
  tree,
  children,
}: {
  tree: TreeNode[];
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [resizing, setResizing] = useState(false);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  const widthRef = useRef(width);

  useEffect(() => {
    widthRef.current = width;
  }, [width]);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSED_KEY) === "1");
      const stored = Number(localStorage.getItem(WIDTH_KEY));
      if (Number.isFinite(stored) && stored >= MIN_WIDTH && stored <= MAX_WIDTH) {
        setWidth(stored);
      }
    } catch {
      /* localStorage unavailable */
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  function commitWidth(next: number) {
    setWidth(next);
    try {
      localStorage.setItem(WIDTH_KEY, String(next));
    } catch {
      /* ignore */
    }
  }

  function onResizeStart(e: ReactPointerEvent<HTMLElement>) {
    if (collapsed) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startX: e.clientX, startWidth: widthRef.current };
    setResizing(true);
  }

  function onResizeMove(e: ReactPointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d) return;
    setWidth(clamp(d.startWidth + (e.clientX - d.startX)));
  }

  function onResizeEnd(e: ReactPointerEvent<HTMLElement>) {
    if (!drag.current) return;
    drag.current = null;
    setResizing(false);
    try {
      localStorage.setItem(WIDTH_KEY, String(widthRef.current));
    } catch {
      /* ignore */
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }

  function onResizeKey(e: ReactKeyboardEvent<HTMLElement>) {
    if (collapsed) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    commitWidth(clamp(widthRef.current + (e.key === "ArrowRight" ? 16 : -16)));
  }

  return (
    <div
      className={`wiki-layout${collapsed ? " wiki-layout-collapsed" : ""}${
        resizing ? " wiki-layout-resizing" : ""
      }`}
      style={{ "--wiki-rail-width": `${width}px` } as CSSProperties}
    >
      <aside
        className={`wiki-rail${collapsed ? " collapsed" : ""}`}
        aria-label="Wiki table of contents"
      >
        <div className="wiki-rail-scroll">
          {collapsed ? (
            <div className="wiki-rail-collapsed-bar">
              <button
                type="button"
                className="wiki-tree-act"
                onClick={toggleCollapsed}
                title="Expand Wiki Docs sidebar"
                aria-label="Expand Wiki Docs sidebar"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <line x1="9" y1="3" x2="9" y2="21" />
                  <path d="M13 9l3 3-3 3" />
                </svg>
              </button>
              <span
                className="wiki-rail-collapsed-label"
                onClick={toggleCollapsed}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleCollapsed();
                  }
                }}
              >
                Wiki Docs
              </span>
            </div>
          ) : (
            <TreeNav tree={tree} onCollapse={toggleCollapsed} />
          )}
        </div>

        {!collapsed && (
          <div
            className="wiki-rail-resize"
            role="separator"
            aria-orientation="vertical"
            aria-label="Drag horizontally to resize Wiki Docs sidebar"
            title="Drag horizontally to resize (double-click to reset)"
            tabIndex={0}
            onPointerDown={onResizeStart}
            onPointerMove={onResizeMove}
            onPointerUp={onResizeEnd}
            onPointerCancel={onResizeEnd}
            onKeyDown={onResizeKey}
            onDoubleClick={() => commitWidth(DEFAULT_WIDTH)}
          />
        )}
      </aside>
      <main className="wiki-main">{children}</main>
    </div>
  );
}
