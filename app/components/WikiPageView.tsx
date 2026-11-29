import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { apiPath } from "sanapp-common-ui";
import { prisma } from "@/lib/prisma";
import { verifyAppSession, type AppUserSession } from "@/lib/session";
import {
  canPublishInSection,
  canViewPage,
  currentViewer,
  pageCanonicalPath,
  sectionChain,
  type Policy,
  type Viewer,
} from "@/lib/wiki";
import { isRequestOnInstituteNetwork } from "@/lib/network";
import { visibilityLabel } from "@/lib/labels";
import { WikiShell } from "./WikiShell";
import { Markdown } from "./Markdown";

export type ResolvedPage = NonNullable<Awaited<ReturnType<typeof import("@/lib/wiki").findPageByShortId>>>;

export function visibilityClass(v: string): string {
  if (v === "PUBLIC") return "wiki-badge-public";
  if (v === "RESTRICTED") return "wiki-badge-restricted";
  return "wiki-badge-auth";
}

export async function SectionBreadcrumb({ chain }: { chain: string[] }) {
  const crumbs: { label: string; href: string }[] = [];
  let acc: string[] = [];
  for (const slug of chain) {
    acc = [...acc, slug];
    crumbs.push({ label: slug, href: `/docs/${acc.join("/")}` });
  }
  return (
    <nav className="wiki-meta" aria-label="Breadcrumb" style={{ marginBottom: "0.75rem" }}>
      <a href={apiPath("/")} style={{ textDecoration: "none" }}>Wiki Docs</a>
      {crumbs.map((c, i) => (
        <span key={i}>
          {" "}/{" "}
          <a href={apiPath(c.href)} style={{ textDecoration: "none" }}>{c.label}</a>
        </span>
      ))}
    </nav>
  );
}

export function RestrictedPageGate({
  me,
  page,
  blockedByNetwork = false,
}: {
  me: AppUserSession | null;
  page: Pick<ResolvedPage, "status" | "visibility" | "instituteNetworkOnly">;
  blockedByNetwork?: boolean;
}) {
  return (
    <WikiShell me={me} active="home">
      <div className="iipe-card" style={{ maxWidth: 540, padding: "1.25rem" }}>
        <h1 style={{ fontSize: "1.2rem", margin: "0 0 0.5rem" }}>
          {blockedByNetwork ? "Institute Network Required" : "This page is restricted"}
        </h1>
        <p style={{ fontSize: "0.92rem" }}>
          {blockedByNetwork
            ? "This page is restricted to the IIPE Institute Network (campus LAN, campus Wi-Fi, or campus VPN) and cannot be accessed from the outside internet."
            : page.status === "DRAFT"
              ? "This page is a draft and has not been published yet."
              : page.visibility === "RESTRICTED"
                ? "This page is only visible to specific roles or users."
                : "You don't have permission to view this page."}
        </p>
        {blockedByNetwork ? (
          <p className="wiki-meta">
            Connect to the IIPE campus network or VPN and reload this page.
          </p>
        ) : !me ? (
          <a className="iipe-btn" href={apiPath("/api/start-oauth")}>
            Sign in to view
          </a>
        ) : (
          <p className="wiki-meta">
            If you believe this is a mistake, contact the App Admin.
          </p>
        )}
      </div>
    </WikiShell>
  );
}

export function WikiPageView({
  me,
  viewer,
  policy,
  page,
  chain,
}: {
  me: AppUserSession | null;
  viewer: Viewer;
  policy: Policy;
  page: ResolvedPage;
  chain: string[];
}) {
  const canonicalPath = pageCanonicalPath(page.shortId, chain, page.slug);
  const content = page.currentVersion?.content ?? "";
  const authorName = page.publishedBy?.name ?? page.createdBy?.name;
  const mayPublish = canPublishInSection(viewer, page.section, policy);

  return (
    <WikiShell me={me} active="home">
      <SectionBreadcrumb chain={chain} />
      <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap", marginBottom: "0.5rem" }}>
        <span className={`wiki-badge ${visibilityClass(page.visibility)}`}>{visibilityLabel(page.visibility)}</span>
        {page.instituteNetworkOnly && (
          <span
            className="wiki-badge wiki-badge-network"
            title="Accessible only from the IIPE campus network, Wi-Fi, or VPN"
          >
            Institute Network Only
          </span>
        )}
        {page.status === "DRAFT" && <span className="wiki-badge wiki-badge-draft">draft</span>}
        {mayPublish && (
          <span style={{ marginLeft: "auto", display: "flex", gap: "0.5rem" }}>
            <a className="iipe-btn secondary" style={{ padding: "0.35rem 0.8rem" }} href={apiPath(`/pages/${page.id}/edit`)}>
              Edit
            </a>
            <a className="iipe-btn ghost" style={{ padding: "0.35rem 0.8rem" }} href={apiPath(`/pages/${page.id}/history`)}>
              History
            </a>
          </span>
        )}
        <span style={{ marginLeft: mayPublish ? "0.5rem" : "auto", display: "flex", gap: "0.5rem" }}>
          <a className="iipe-btn ghost" style={{ padding: "0.35rem 0.8rem" }} href={apiPath(`${canonicalPath}/activity`)}>
            Activity
          </a>
        </span>
      </div>

      <Markdown content={content} />

      <div className="wiki-meta" style={{ marginTop: "1.5rem", borderTop: "1px solid var(--iipe-border, #e5e7eb)", paddingTop: "0.75rem" }}>
        {authorName && <>Last published by {authorName}</>}
        {page.publishedAt && (
          <>
            {" "}
            · {page.publishedAt.toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })}
          </>
        )}
        {page.status === "DRAFT" && <> · Draft (not public)</>}
      </div>
    </WikiShell>
  );
}

const IST_MS = (5 * 60 + 30) * 60 * 1000;
const fmtIst = (d: Date) => {
  const ist = new Date(d.getTime() + IST_MS);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${ist.toISOString().slice(0, 10)} ${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())} IST`;
};

function ActivityBreadcrumb({ chain, page }: { chain: string[]; page: string }) {
  return (
    <nav className="wiki-meta" aria-label="Breadcrumb" style={{ marginBottom: "0.75rem" }}>
      <a href={apiPath("/")}>Wiki Docs</a>
      {chain.map((c) => (
        <span key={c}>
          {" / "}
          <span>{c}</span>
        </span>
      ))}
      {" / "}
      <span>{page}</span>
    </nav>
  );
}

export async function PageActivityView({ page }: { page: ResolvedPage }) {
  const store = await cookies();
  const session = store.get("wikidocs_session")?.value ?? "";
  const me = await verifyAppSession(session);
  const viewer = await currentViewer();
  const onInstituteNetwork = await isRequestOnInstituteNetwork();

  if (!canViewPage(page, viewer, onInstituteNetwork)) notFound();

  const chain = await sectionChain(page.sectionId);
  const canonicalPath = pageCanonicalPath(page.shortId, chain, page.slug);
  const isAdmin = viewer?.role === "ADMIN";

  // WHO changed it — visible to everyone who can read the page.
  // WHAT exactly changed (content diffs) — App Admin only.
  const versions = await prisma.wikiPageVersion.findMany({
    where: { pageId: page.id },
    orderBy: { version: "desc" },
    include: { author: { select: { name: true } } },
  });

  return (
    <WikiShell me={me} active="home">
      <ActivityBreadcrumb chain={chain} page="Activity" />
      <h1 className="iipe-page-title">Activity — {page.title}</h1>
      <p className="iipe-page-sub">
        Every edit recorded for this page, newest first.
        {!isAdmin && (
          <> The exact content changes of each edit are visible to the App Admin only.</>
        )}
      </p>

      <div className="mt-4">
        <a className="iipe-btn secondary" href={apiPath(canonicalPath)}>
          ← Back to page
        </a>
      </div>

      <div style={{ display: "grid", gap: "0.75rem", marginTop: "1rem" }}>
        {versions.map((v, i) => {
          const prev = isAdmin && i < versions.length - 1 ? versions[i + 1] : null;
          let diffBlock: ReactNode = null;
          if (prev) {
            const a = prev.content.split(/\r?\n/);
            const b = v.content.split(/\r?\n/);
            const countA = new Map<string, number>();
            const countB = new Map<string, number>();
            for (const l of a) countA.set(l, (countA.get(l) ?? 0) + 1);
            for (const l of b) countB.set(l, (countB.get(l) ?? 0) + 1);
            const added: string[] = [];
            const removed: string[] = [];
            for (const l of b) {
              const c = countA.get(l) ?? 0;
              if (c > 0) countA.set(l, c - 1);
              else added.push(l);
            }
            for (const l of a) {
              const c = countB.get(l) ?? 0;
              if (c > 0) countB.set(l, c - 1);
              else removed.push(l);
            }
            diffBlock =
              added.length || removed.length ? (
                <div style={{ display: "grid", gap: "0.5rem", marginTop: "0.6rem" }}>
                  {removed.length > 0 && (
                    <div className="wiki-card" style={{ padding: "0.6rem 0.8rem", borderLeft: "3px solid var(--iipe-danger, #dc2626)" }}>
                      <div className="wiki-meta">Removed ({removed.length})</div>
                      <pre style={{ whiteSpace: "pre-wrap", margin: "0.35rem 0 0", fontSize: "0.8rem" }}>
                        {removed.slice(0, 60).join("\n")}
                      </pre>
                    </div>
                  )}
                  {added.length > 0 && (
                    <div className="wiki-card" style={{ padding: "0.6rem 0.8rem", borderLeft: "3px solid #16a34a" }}>
                      <div className="wiki-meta">Added ({added.length})</div>
                      <pre style={{ whiteSpace: "pre-wrap", margin: "0.35rem 0 0", fontSize: "0.8rem" }}>
                        {added.slice(0, 60).join("\n")}
                      </pre>
                    </div>
                  )}
                </div>
              ) : (
                <div className="wiki-meta" style={{ marginTop: "0.5rem" }}>No text changes in this version.</div>
              );
          }

          return (
            <details key={v.id} className="wiki-card" open={isAdmin && i === 0}>
              <summary style={{ cursor: "pointer", display: "flex", flexWrap: "wrap", gap: "0.6rem", alignItems: "baseline" }}>
                <strong>Version {v.version}</strong>
                <span>{v.isPublished ? "published" : "draft save"}</span>
                <span className="wiki-meta">
                  by <strong>{v.author?.name ?? "Unknown"}</strong> · {fmtIst(v.createdAt)}
                </span>
                {isAdmin && i === 0 && <span className="wiki-badge">current</span>}
              </summary>
              <div style={{ marginTop: "0.5rem" }}>
                {v.changeSummary && (
                  <div className="wiki-meta">
                    Change summary: <em>{v.changeSummary}</em>
                  </div>
                )}
                {isAdmin ? (
                  diffBlock
                ) : (
                  <div className="wiki-meta" style={{ marginTop: "0.4rem" }}>
                    Content-level changes are visible to the App Admin only.
                  </div>
                )}
              </div>
            </details>
          );
        })}
        {versions.length === 0 && (
          <div className="wiki-card">No versions recorded yet.</div>
        )}
      </div>
    </WikiShell>
  );
}
