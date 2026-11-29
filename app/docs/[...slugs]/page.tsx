import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { apiPath } from "sanapp-common-ui";
import { prisma } from "@/lib/prisma";
import { verifyAppSession } from "@/lib/session";
import {
  canPublishInSection,
  canViewPage,
  currentViewer,
  getPolicy,
  pageCanonicalPath,
  resolvePath,
  sectionChain,
} from "@/lib/wiki";
import { isRequestOnInstituteNetwork } from "@/lib/network";
import { visibilityLabel } from "@/lib/labels";
import { WikiShell } from "../../components/WikiShell";
import {
  RestrictedPageGate,
  SectionBreadcrumb,
  visibilityClass,
} from "../../components/WikiPageView";

export const dynamic = "force-dynamic";

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";
const APP_BASE_URL = process.env.APP_BASE_URL ?? "";

export default async function DocsPage({
  params,
}: {
  params: Promise<{ slugs: string[] }>;
}) {
  const { slugs } = await params;

  const isActivity = slugs.length >= 2 && slugs[slugs.length - 1] === "activity";
  const resolveSlugs = isActivity ? slugs.slice(0, -1) : slugs;

  const store = await cookies();
  const session = store.get("wikidocs_session")?.value ?? "";
  const me = await verifyAppSession(session);
  const viewer = await currentViewer();
  const policy = await getPolicy();
  const onInstituteNetwork = await isRequestOnInstituteNetwork();

  const target = await resolvePath(resolveSlugs);
  if (!target) notFound();

  const fullPath = `${BASE_PATH}/docs/${slugs.join("/")}`;

  // ---- Section index -------------------------------------------------
  if (target.kind === "section") {
    if (isActivity) notFound();
    const section = await prisma.wikiSection.findUnique({
      where: { id: target.sectionId },
      include: { children: { orderBy: { sortOrder: "asc" } }, pages: true },
    });
    if (!section) notFound();
    const chain = await sectionChain(section.id);
    const mayPublish = canPublishInSection(viewer, section, policy);
    const visiblePages = section.pages
      .filter((p) => canViewPage(p, viewer, onInstituteNetwork) || (p.status === "DRAFT" && viewer?.role === "ADMIN"))
      .sort((a, b) => a.title.localeCompare(b.title));

    return (
      <WikiShell me={me} active="home">
        <SectionBreadcrumb chain={chain} />
        <h1 className="iipe-page-title">{section.name}</h1>
        {section.description && <p className="iipe-page-sub">{section.description}</p>}

        {mayPublish && (
          <div style={{ margin: "0.75rem 0 1.25rem" }}>
            <a
              className="iipe-btn"
              href={apiPath(`/pages/new?section=${section.id}`)}
            >
              + New page in {section.name}
            </a>
          </div>
        )}

        {section.children.length > 0 && (
          <>
            <h2 style={{ fontSize: "1.1rem", margin: "1rem 0 0.5rem" }}>Sub-sections</h2>
            <div style={{ display: "grid", gap: "0.75rem", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
              {section.children.map((c) => (
                <a key={c.id} className="wiki-card" href={apiPath(`/docs/${[...chain, c.slug].join("/")}`)}>
                  <div style={{ fontWeight: 700 }}>{c.name}</div>
                  {c.description && <div className="wiki-meta">{c.description}</div>}
                </a>
              ))}
            </div>
          </>
        )}

        <h2 style={{ fontSize: "1.1rem", margin: "1.25rem 0 0.5rem" }}>Pages</h2>
        {visiblePages.length === 0 ? (
          <div className="wiki-card wiki-meta">No pages here yet.</div>
        ) : (
          <div style={{ display: "grid", gap: "0.75rem", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" }}>
            {visiblePages.map((p) => (
              <a
                key={p.id}
                className="wiki-card"
                href={apiPath(pageCanonicalPath(p.shortId, chain, p.slug))}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                  <span style={{ fontWeight: 700 }}>{p.title}</span>
                  {p.status === "DRAFT" && <span className="wiki-badge wiki-badge-draft">draft</span>}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap", marginTop: 6 }}>
                  <span className={`wiki-badge ${visibilityClass(p.visibility)}`}>
                    {visibilityLabel(p.visibility)}
                  </span>
                  {p.instituteNetworkOnly && (
                    <span className="wiki-badge wiki-badge-network">Institute Network</span>
                  )}
                </div>
              </a>
            ))}
          </div>
        )}
      </WikiShell>
    );
  }

  // ---- Legacy /docs/... page URL -> redirect to permanent /<shortId>/... ----
  const page = target.page;
  if (!canViewPage(page, viewer, onInstituteNetwork)) {
    if (isActivity) notFound();
    const blockedByNetwork = Boolean(page.instituteNetworkOnly && !onInstituteNetwork && page.status !== "DRAFT");
    if (!blockedByNetwork && !me && page.visibility === "AUTHENTICATED" && page.status !== "DRAFT") {
      const ret = encodeURIComponent(fullPath);
      redirect(`${APP_BASE_URL}/api/start-oauth?returnTo=${ret}`);
    }
    return <RestrictedPageGate me={me} page={page} blockedByNetwork={blockedByNetwork} />;
  }

  if (isActivity && !page.showActivity && viewer?.role !== "ADMIN") {
    notFound();
  }

  const chain = await sectionChain(page.sectionId);
  const targetPath = pageCanonicalPath(page.shortId, chain, page.slug);
  redirect(isActivity ? `${targetPath}/activity` : targetPath);
}
