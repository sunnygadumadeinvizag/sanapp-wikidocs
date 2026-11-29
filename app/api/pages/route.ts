import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { verifyAppSession } from "@/lib/session";
import { canViewPage, canPublishInSection, createUniqueShortId, getPolicy, slugify, sectionChain } from "@/lib/wiki";
import { isNextRequestOnInstituteNetwork } from "@/lib/network";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

async function viewer() {
  const store = await cookies();
  const session = store.get("wikidocs_session")?.value ?? "";
  const me = await verifyAppSession(session);
  return me ? { username: me.username, role: me.role, primaryRole: me.primaryRole } : null;
}

export async function GET(request: NextRequest) {
  const v = await viewer();
  const onInstituteNetwork = isNextRequestOnInstituteNetwork(request);
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase();
  const sectionId = request.nextUrl.searchParams.get("sectionId") ?? "";

  const pages = await prisma.wikiPage.findMany({
    where: {
      sectionId: sectionId || undefined,
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: "insensitive" } },
              { slug: { contains: q, mode: "insensitive" } },
              { shortId: { contains: q, mode: "insensitive" } },
              // Full-text: match inside the current version's markdown body too.
              { currentVersion: { content: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    include: { section: true, currentVersion: true },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });

  const visible = [];
  for (const p of pages) {
    if (!canViewPage(p, v, onInstituteNetwork)) continue;
    const chain = await sectionChain(p.sectionId);
    const content = p.currentVersion?.content?.replace(/[#*`>\[\]!-]/g, "") ?? "";
    // Show a snippet centred on the first match so text hits have context.
    const idx = q ? content.toLowerCase().indexOf(q) : -1;
    const excerpt =
      idx >= 0
        ? `${idx > 20 ? "…" : ""}${content.slice(Math.max(0, idx - 20), idx + q.length + 120)}…`
        : content.slice(0, 160);
    visible.push({
      id: p.id,
      shortId: p.shortId,
      title: p.title,
      slug: p.slug,
      visibility: p.visibility,
      instituteNetworkOnly: p.instituteNetworkOnly,
      status: p.status,
      sectionName: p.section.name,
      sectionPath: chain,
      updatedAtLabel: p.updatedAt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }),
      excerpt,
    });
  }
  return NextResponse.json({ pages: visible });
}

export async function POST(request: NextRequest) {
  const v = await viewer();
  if (!v) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const policy = await getPolicy();
  const me = v as { username: string; role: string; primaryRole: string; name?: string };
  const body = await request.json().catch(() => ({}));
  const {
    sectionId,
    title,
    slug: slugInput,
    content = "",
    visibility = "AUTHENTICATED",
    instituteNetworkOnly = false,
    showActivity = false,
    allowedRoles = [],
    allowedUsers = [],
  } = body as any;

  if (!sectionId || !title?.trim()) {
    return NextResponse.json({ error: "sectionId and title are required" }, { status: 400 });
  }
  const section = await prisma.wikiSection.findUnique({ where: { id: sectionId } });
  if (!section) return NextResponse.json({ error: "section_not_found" }, { status: 400 });
  if (!canPublishInSection(v, section, policy)) {
    return NextResponse.json({ error: "not_allowed" }, { status: 403 });
  }

  const local = await prisma.appUser.findUnique({ where: { username: v.username } });
  // The editor sends the slug it shows in the form; fall back to the title.
  const slug = (slugInput?.trim() ? slugify(slugInput) : "") || slugify(title);
  const existing = await prisma.wikiPage.findUnique({
    where: { sectionId_slug: { sectionId, slug } },
  });
  if (existing) {
    return NextResponse.json({ error: "slug_exists", slug: existing.slug }, { status: 409 });
  }

  const shortId = await createUniqueShortId();
  const networkOnly = Boolean(instituteNetworkOnly);
  const activityEnabled = Boolean(showActivity);
  const page = await prisma.wikiPage.create({
    data: {
      shortId,
      sectionId,
      title: title.trim(),
      slug,
      visibility: visibility as any,
      instituteNetworkOnly: networkOnly,
      showActivity: activityEnabled,
      allowedRoles,
      allowedUsers,
      status: "DRAFT",
      createdById: local?.id ?? null,
    },
  });
  const version = await prisma.wikiPageVersion.create({
    data: {
      pageId: page.id,
      version: 1,
      title: page.title,
      content,
      changeSummary: "Initial draft",
      authorId: local?.id ?? null,
      isPublished: false,
    },
  });
  await prisma.wikiPage.update({ where: { id: page.id }, data: { currentVersionId: version.id } });

  await audit({
    actorUsername: v.username,
    actorName: (me as any).name ?? v.username,
    action: "CREATE_PAGE",
    targetType: "PAGE",
    targetId: page.id,
    details: { title: page.title, section: section.name, shortId: page.shortId, instituteNetworkOnly: networkOnly },
  });

  return NextResponse.json({ page: { id: page.id, shortId: page.shortId, slug: page.slug } }, { status: 201 });
}
