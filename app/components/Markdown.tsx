"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { apiPath } from "sanapp-common-ui";

function basepathHref(href: string | undefined): string | undefined {
  if (!href) return href;
  // Root-relative links (including /api/files/…) must carry the basePath so
  // they resolve under /wikidocs in production. Leave external // and http(s) alone.
  if (href.startsWith("/") && !href.startsWith("//")) {
    return apiPath(href);
  }
  return href;
}

/** Links that should open in their own tab: uploads and external sites. */
function opensInNewTab(href: string | undefined): boolean {
  if (!href) return false;
  return (
    href.startsWith("http") ||
    href.startsWith("/api/files/") ||
    href.startsWith("/uploads/")
  );
}

export function Markdown({ content }: { content: string }) {
  return (
    <div className="wiki-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a({ href, children }) {
            // Attached files (images, PDFs, office docs) and external links
            // open in a new tab, so a reader never loses the document they
            // were reading. In-wiki links stay in place.
            const external = opensInNewTab(href);
            return (
              <a
                href={basepathHref(href)}
                target={external ? "_blank" : undefined}
                rel={external ? "noreferrer" : undefined}
              >
                {children}
              </a>
            );
          },
          img({ src, alt }) {
            const raw = typeof src === "string" ? src : undefined;
            const url = raw && raw.startsWith("/") && !raw.startsWith("//") ? apiPath(raw) : raw;
            const image = <img src={url} alt={alt ?? ""} loading="lazy" />;
            // A page-relative image (an upload) is clickable: it opens full
            // size in its own tab, under the same visibility rule as the page.
            if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return image;
            return (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                title={alt ? `${alt} — open full size` : "Open full size"}
                className="wiki-img-link"
                // No link underline/colour over the picture itself.
                style={{ textDecoration: "none", cursor: "zoom-in", display: "inline-block" }}
              >
                {image}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
