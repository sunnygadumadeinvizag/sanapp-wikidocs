"use client";

import { useMemo, useRef, useState } from "react";
import { apiPath } from "sanapp-common-ui";

export type TreeNode = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  pages: { id: string; shortId: string; slug: string; title: string; status: string }[];
  children: TreeNode[];
};

function collectSectionDetails(root: HTMLElement | null): HTMLDetailsElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLDetailsElement>("details.wiki-tree-details"));
}

function filterTree(nodes: TreeNode[], rawQuery: string): TreeNode[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return nodes;

  const out: TreeNode[] = [];
  for (const n of nodes) {
    const secMatches =
      n.name.toLowerCase().includes(q) || n.slug.toLowerCase().includes(q);
    const matchingPages = n.pages.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.shortId.toLowerCase().includes(q)
    );
    const matchingChildren = filterTree(n.children, rawQuery);

    if (secMatches) {
      out.push({
        ...n,
        pages: matchingPages.length > 0 ? matchingPages : n.pages,
        children: matchingChildren.length > 0 ? matchingChildren : n.children,
      });
    } else if (matchingPages.length > 0 || matchingChildren.length > 0) {
      out.push({
        ...n,
        pages: matchingPages,
        children: matchingChildren,
      });
    }
  }
  return out;
}

function SectionNode({
  node,
  path,
  depth,
  forceOpen,
}: {
  node: TreeNode;
  path: string[];
  depth: number;
  forceOpen?: boolean;
}) {
  const sectionHref = apiPath(`/docs/${[...path, node.slug].join("/")}`);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(depth < 2);
  const isOpen = forceOpen || open;
  const isEmpty = node.pages.length === 0 && node.children.length === 0;

  return (
    <div className="wiki-tree-section">
      <details
        className="wiki-tree-details"
        open={isOpen}
        ref={detailsRef}
        onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
      >
        <summary>
          <button
            type="button"
            className="wiki-tree-toggle"
            aria-expanded={isOpen}
            aria-label={isOpen ? `Collapse ${node.name}` : `Expand ${node.name}`}
            title={isOpen ? `Collapse ${node.name}` : `Expand ${node.name}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const d = detailsRef.current;
              if (d) {
                d.open = !d.open;
                setOpen(d.open);
              }
            }}
          >
            {isOpen ? "−" : "+"}
          </button>
          <a href={sectionHref}>{node.name}</a>
          {isEmpty && <span className="wiki-tree-count" title="Empty section">0</span>}
        </summary>
        <div className="wiki-tree-body">
          {node.pages.map((p) => (
            <a
              key={p.id}
              className="wiki-tree-page"
              href={apiPath(`/${[p.shortId, ...path, node.slug, p.slug].join("/")}`)}
            >
              {p.title}
              {p.status === "DRAFT" && <span className="wiki-draft-badge">draft</span>}
            </a>
          ))}
          {node.children.map((c) => (
            <SectionNode
              key={c.id}
              node={c}
              path={[...path, node.slug]}
              depth={depth + 1}
              forceOpen={forceOpen}
            />
          ))}
        </div>
      </details>
    </div>
  );
}

export function TreeNav({
  tree,
  onCollapse,
}: {
  tree: TreeNode[];
  onCollapse?: () => void;
}) {
  const navRef = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const visibleTree = useMemo(() => filterTree(tree, query), [tree, query]);
  const searching = query.trim().length > 0;

  function setAll(open: boolean) {
    const root = navRef.current;
    for (const d of collectSectionDetails(root)) d.open = open;
  }

  return (
    <nav className="wiki-tree" aria-label="Wiki sections" ref={navRef}>
      <div className="wiki-tree-head">
        <a className="wiki-tree-root" href={apiPath("/")}>
          Wiki Docs
        </a>
        <div className="wiki-tree-actions" role="group" aria-label="Wiki sidebar controls">
          {tree.length > 0 && (
            <>
              <button
                type="button"
                className="wiki-tree-act"
                title="Expand all sections"
                aria-label="Expand all sections"
                onClick={() => setAll(true)}
              >
                ＋
              </button>
              <button
                type="button"
                className="wiki-tree-act"
                title="Collapse all sections"
                aria-label="Collapse all sections"
                onClick={() => setAll(false)}
              >
                −
              </button>
            </>
          )}
          {onCollapse && (
            <button
              type="button"
              className="wiki-tree-act"
              title="Minimize Wiki Docs sidebar"
              aria-label="Minimize Wiki Docs sidebar"
              onClick={onCollapse}
            >
              <svg
                width="13"
                height="13"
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
                <path d="M15 9l-3 3 3 3" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {tree.length > 0 && (
        <div className="wiki-tree-search-wrap">
          <svg
            className="wiki-tree-search-icon"
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search sections & pages…"
            aria-label="Search sections and pages"
            className="wiki-tree-search"
          />
          {query && (
            <button
              type="button"
              className="wiki-tree-search-clear"
              aria-label="Clear sidebar search"
              onClick={() => setQuery("")}
            >
              ×
            </button>
          )}
        </div>
      )}

      {visibleTree.length === 0 ? (
        <p className="wiki-tree-empty">
          {searching ? "No matching sections or pages." : "No sections yet."}
        </p>
      ) : (
        visibleTree.map((n) => (
          <SectionNode
            key={n.id}
            node={n}
            path={[]}
            depth={0}
            forceOpen={searching}
          />
        ))
      )}
    </nav>
  );
}
