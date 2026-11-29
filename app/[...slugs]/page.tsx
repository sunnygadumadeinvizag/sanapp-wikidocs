import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { verifyAppSession } from "@/lib/session";
import {
  canViewPage,
  currentViewer,
  findPageByShortId,
  getPolicy,
  sectionChain,
  SHORT_ID_RE,
} from "@/lib/wiki";
import { isRequestOnInstituteNetwork } from "@/lib/network";
import {
  PageActivityView,
  RestrictedPageGate,
  WikiPageView,
} from "../components/WikiPageView";

export const dynamic = "force-dynamic";

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";
const APP_BASE_URL = process.env.APP_BASE_URL ?? "";

export default async function ShortIdPage({
  params,
}: {
  params: Promise<{ slugs: string[] }>;
}) {
  const { slugs } = await params;

  if (!slugs.length || !SHORT_ID_RE.test(slugs[0])) {
    notFound();
  }

  const isActivity = slugs.length >= 2 && slugs[slugs.length - 1] === "activity";
  const page = await findPageByShortId(slugs[0]);
  if (!page) notFound();

  const store = await cookies();
  const session = store.get("wikidocs_session")?.value ?? "";
  const me = await verifyAppSession(session);
  const viewer = await currentViewer();
  const policy = await getPolicy();
  const onInstituteNetwork = await isRequestOnInstituteNetwork();

  // Enforce page visibility (and institute network check) before revealing canonical slugs.
  if (!canViewPage(page, viewer, onInstituteNetwork)) {
    if (isActivity) notFound();
    const blockedByNetwork = Boolean(page.instituteNetworkOnly && !onInstituteNetwork && page.status !== "DRAFT");
    if (!blockedByNetwork && !me && page.visibility === "AUTHENTICATED" && page.status !== "DRAFT") {
      const ret = encodeURIComponent(`${BASE_PATH}/${slugs.join("/")}`);
      redirect(`${APP_BASE_URL}/api/start-oauth?returnTo=${ret}`);
    }
    return <RestrictedPageGate me={me} page={page} blockedByNetwork={blockedByNetwork} />;
  }

  const chain = await sectionChain(page.sectionId);
  const canonicalSegments = isActivity
    ? [page.shortId, ...chain, page.slug, "activity"]
    : [page.shortId, ...chain, page.slug];

  // Auto-redirect to the canonical URL whenever case or section/page slugs differ.
  const matchesCanonical =
    slugs.length === canonicalSegments.length &&
    slugs.every((seg, i) => seg === canonicalSegments[i]);

  if (!matchesCanonical) {
    redirect(`/${canonicalSegments.join("/")}`);
  }

  if (isActivity) {
    if (!page.showActivity && viewer?.role !== "ADMIN") notFound();
    return <PageActivityView page={page} />;
  }

  return (
    <WikiPageView
      me={me}
      viewer={viewer}
      policy={policy}
      page={page}
      chain={chain}
    />
  );
}
