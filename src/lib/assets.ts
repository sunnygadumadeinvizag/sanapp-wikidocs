import { prisma } from "./prisma";
import { canViewPage, type Viewer } from "./wiki";

/* ------------------------------------------------------------------
   Uploads (WikiAsset) — who may fetch a file.

   Rule the wiki follows: an upload is readable exactly when the document
   it belongs to is readable. So a file attached to a page inherits that
   page's visibility (PUBLIC / AUTHENTICATED / RESTRICTED), and a file
   embedded by any page is readable by whoever can read that page. That is
   what makes images render on public pages and lets readers open the
   attachments of a page they are allowed to read.
   ------------------------------------------------------------------ */

/** The page fields the visibility check needs. */
type PageRow = {
  status: string;
  visibility: string;
  instituteNetworkOnly?: boolean;
  allowedRoles: string[];
  allowedUsers: string[];
};

/**
 * May this viewer fetch this upload?
 *   1. the page the upload belongs to is readable, or
 *   2. any page whose current body embeds it is readable.
 *
 * Anything else — drafts, uploads nobody has embedded yet, restricted
 * pages the viewer cannot read — is refused. Callers add their own
 * author-preview allowance on top.
 *
 * `preloaded` lets a caller that already fetched the asset row (with its
 * page) skip the first query.
 */
export async function canViewAsset(
  storedName: string,
  viewer: Viewer,
  preloaded?: { page?: PageRow | null } | null,
  onInstituteNetwork = false
): Promise<boolean> {
  let page: PageRow | null | undefined = preloaded ? (preloaded.page ?? null) : undefined;
  if (page === undefined) {
    const asset = await prisma.wikiAsset.findUnique({
      where: { storedName },
      include: { page: true },
    });
    page = asset?.page ?? null;
  }
  if (page && canViewPage(page, viewer, onInstituteNetwork)) return true;

  // Not (yet) linked to a page — or linked to one this viewer cannot read.
  // Fall back to whoever embeds it in their current body.
  const embedding = await prisma.wikiPage.findMany({
    where: { currentVersion: { content: { contains: storedName } } },
    select: {
      status: true,
      visibility: true,
      instituteNetworkOnly: true,
      allowedRoles: true,
      allowedUsers: true,
    },
    take: 25,
  });
  return embedding.some((p) => canViewPage(p, viewer, onInstituteNetwork));
}
