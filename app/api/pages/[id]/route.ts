import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { verifyAppSession } from "@/lib/session";
import { canViewPage, canPublishInSection, getPolicy, slugify } from "@/lib/wiki";
import { isNextRequestOnInstituteNetwork } from "@/lib/network";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

async function viewer() {
  const store = await cookies();
  const session = store.get("wikidocs_session")?.value ?? "";
  const me = await verifyAppSession(session);
  return me ? { username: me.username, role: me.role, primaryRole: me.primaryRole, name: me.name } : null;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const v = await viewer();
  const onInstituteNetwork = isNextRequestOnInstituteNetwork(request);
  const page = await prisma.wikiPage.findUnique({
    where: { id },
    include: { currentVersion: true, section: true },
  });
  if (!page) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!canViewPage(page, v, onInstituteNetwork)) {
    return NextResponse.json({ error: "not_allowed" }, { status: 403 });
  }
  return NextResponse.json({
    page: {
      id: page.id,
      shortId: page.shortId,
      title: page.title,
      slug: page.slug,
      sectionId: page.sectionId,
      sectionName: page.section.name,
      visibility: page.visibility,
      instituteNetworkOnly: page.instituteNetworkOnly,
      showActivity: page.showActivity,
      allowedRoles: page.allowedRoles,
      allowedUsers: page.allowedUsers,
      status: page.status,
      publishedAt: page.publishedAt,
      content: page.currentVersion?.content ?? "",
      currentVersionId: page.currentVersionId,
      version: page.currentVersion?.version ?? 0,
      updatedAtLabel: page.updatedAt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }),
    },
  });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const v = await viewer();
  if (!v) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const policy = await getPolicy();
  const local = await prisma.appUser.findUnique({ where: { username: v.username } });
  const body = await request.json().catch(() => ({}));
  const { title, content, changeSummary, visibility, instituteNetworkOnly, showActivity, allowedRoles, allowedUsers, slug, sectionId, action } = body as any;

  const page = await prisma.wikiPage.findUnique({
    where: { id },
    include: { section: true, currentVersion: true },
  });
  if (!page) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!canPublishInSection(v, page.section, policy)) {
    return NextResponse.json({ error: "not_allowed" }, { status: 403 });
  }

  const nextTitle = title?.trim() || page.title;
  let nextSlug = page.slug;
  if (slug?.trim() && slug.trim() !== page.slug) {
    const candidate = slugify(slug);
    const clash = await prisma.wikiPage.findUnique({
      where: { sectionId_slug: { sectionId: page.sectionId, slug: candidate } },
    });
    if (clash && clash.id !== page.id) {
      return NextResponse.json({ error: "slug_exists" }, { status: 409 });
    }
    nextSlug = candidate;
  }

  // Pages can be moved to another section from the editor. (sectionId, slug) is
  // unique, so a move is refused when the target section already uses the slug.
  let nextSectionId = page.sectionId;
  if (typeof sectionId === "string" && sectionId.trim() && sectionId !== page.sectionId) {
    const target = await prisma.wikiSection.findUnique({ where: { id: sectionId } });
    if (!target) return NextResponse.json({ error: "section_not_found" }, { status: 400 });
    if (!canPublishInSection(v, target, policy)) {
      return NextResponse.json({ error: "not_allowed" }, { status: 403 });
    }
    const clash = await prisma.wikiPage.findUnique({
      where: { sectionId_slug: { sectionId, slug: nextSlug } },
    });
    if (clash && clash.id !== page.id) {
      return NextResponse.json({ error: "slug_exists" }, { status: 409 });
    }
    nextSectionId = target.id;
  }

  const isSave = action === "save" || !action;
  const isPublish = action === "publish";
  const isUnpublish = action === "unpublish";

  if (isSave || isPublish) {
    const version = await prisma.wikiPageVersion.create({
      data: {
        pageId: page.id,
        version: (page.currentVersion?.version ?? 0) + 1,
        title: nextTitle,
        content: content ?? page.currentVersion?.content ?? "",
        changeSummary: changeSummary?.trim() || (isPublish ? "Publish" : "Draft update"),
        authorId: local?.id ?? null,
        isPublished: isPublish,
        publishedAt: isPublish ? new Date() : null,
      },
    });
    await prisma.wikiPage.update({
      where: { id: page.id },
      data: {
        sectionId: nextSectionId,
        title: nextTitle,
        slug: nextSlug,
        visibility: visibility ?? page.visibility,
        instituteNetworkOnly:
          typeof instituteNetworkOnly === "boolean"
            ? instituteNetworkOnly
            : page.instituteNetworkOnly,
        showActivity:
          typeof showActivity === "boolean"
            ? showActivity
            : page.showActivity,
        allowedRoles: allowedRoles ?? page.allowedRoles,
        allowedUsers: allowedUsers ?? page.allowedUsers,
        currentVersionId: version.id,
        status: isPublish ? "PUBLISHED" : page.status,
        publishedAt: isPublish ? new Date() : page.publishedAt,
        publishedById: isPublish ? (local?.id ?? null) : page.publishedById,
      },
    });
    await audit({
      actorUsername: v.username,
      actorName: v.name ?? v.username,
      action: isPublish ? "PUBLISH_PAGE" : "SAVE_VERSION",
      targetType: "PAGE",
      targetId: page.id,
      details: {
        title: nextTitle,
        version: (page.currentVersion?.version ?? 0) + 1,
        ...(typeof instituteNetworkOnly === "boolean" ? { instituteNetworkOnly } : {}),
        ...(nextSectionId !== page.sectionId ? { movedFromSectionId: page.sectionId, movedToSectionId: nextSectionId } : {}),
      },
    });
  } else if (isUnpublish) {
    await prisma.wikiPage.update({
      where: { id: page.id },
      data: { status: "DRAFT", publishedAt: null, publishedById: null },
    });
    await audit({
      actorUsername: v.username,
      actorName: v.name ?? v.username,
      action: "UNPUBLISH_PAGE",
      targetType: "PAGE",
      targetId: page.id,
      details: { title: page.title },
    });
  }

  const updated = await prisma.wikiPage.findUnique({
    where: { id },
    include: { currentVersion: true },
  });
  return NextResponse.json({ page: updated });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const v = await viewer();
  if (!v) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (v.role !== "ADMIN") {
    return NextResponse.json({ error: "not_allowed" }, { status: 403 });
  }
  const page = await prisma.wikiPage.findUnique({ where: { id } });
  if (!page) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await prisma.wikiPage.delete({ where: { id } });
  await audit({
    actorUsername: v.username,
    actorName: v.name ?? v.username,
    action: "DELETE_PAGE",
    targetType: "PAGE",
    targetId: id,
    details: { title: page.title },
  });
  return NextResponse.json({ ok: true });
}
