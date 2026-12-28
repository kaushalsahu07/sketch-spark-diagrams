import type { Plugin } from "vite";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkspaceLoading } from "../src/components/WorkspaceLoading";

const pages = {
  "/": {
    title: "SketchSpark – Online Diagram Maker & AI Flowchart Generator",
    description: "Create flowcharts, mind maps and architecture diagrams in your browser. Start with a template, import Mermaid or draft with AI. Export SVG, PNG, PDF or JSON.",
    type: "WebApplication",
  },
  "/guide.html": {
    title: "How to make flowcharts and edit Mermaid diagrams | SketchSpark",
    description: "Try a sample Mermaid flowchart, draft a diagram from a prompt and choose an export format for documentation, printing or later editing.",
    type: "TechArticle",
  },
  "/terms": {
    title: "Terms & Conditions · SketchSpark",
    description: "Read the rules for SketchSpark accounts, sharing diagrams, using AI features and keeping backups.",
    type: "WebPage",
  },
  "/privacy": {
    title: "Privacy Policy · SketchSpark",
    description: "Learn how SketchSpark handles guest boards, account information, shared rooms, cloud storage and requests to AI providers.",
    type: "WebPage",
  },
};

export function discovery(Privacy: ComponentType, Terms: ComponentType): Plugin {
  let origin = "https://sketch-spark-diagrams.vercel.app";
  function metadata(path: keyof typeof pages) {
    const { title, description, type } = pages[path];
    const url = origin + path;
    const image = origin + "/opengraph.png";
    const imageAlt = "SketchSpark AI-powered whiteboard showing an approval flowchart, a mind map and a Kanban board.";
    const schema = {
      "@context": "https://schema.org", "@type": type, url, description, image,
      name: path === "/" ? "SketchSpark" : title,
      ...(path === "/" && {
        applicationCategory: "DesignApplication", operatingSystem: "Any",
        browserRequirements: "Requires JavaScript",
        featureList: ["Flowchart templates", "AI diagram generation", "Mermaid flowchart import", "Live collaboration", "SVG, PNG, PDF and JSON export"],
      }),
    };
    return `<title>${title.replaceAll("&", "&amp;")}</title>
    <meta name="description" content="${description}">
    <link rel="canonical" href="${url}">
    <meta property="og:site_name" content="SketchSpark">
    <meta property="og:type" content="${path === "/guide.html" ? "article" : "website"}">
    <meta property="og:title" content="${title.replaceAll("&", "&amp;")}">
    <meta property="og:description" content="${description}">
    <meta property="og:url" content="${url}">
    <meta property="og:image" content="${image}">
    <meta property="og:image:type" content="image/png">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="${imageAlt}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:image" content="${image}">
    <meta name="twitter:image:alt" content="${imageAlt}">
    <script type="application/ld+json">${JSON.stringify(schema)}</script>`;
  }

  return {
    name: "public-discovery",
    configResolved({ env }) {
      const site = env.SKETCH_PUBLIC_SITE_ORIGIN;
      if (site) {
        if (!site.startsWith("https://") || new URL(site).origin !== site)
          throw Error("SKETCH_PUBLIC_SITE_ORIGIN must be an HTTPS origin without a trailing slash.");
        origin = site;
      }
    },
    transformIndexHtml(html, ctx) {
      return html
        .replace("<!--workspace-loading-->", () => renderToStaticMarkup(createElement(WorkspaceLoading)))
        .replace("</head>", metadata(ctx.path === "/guide.html" ? "/guide.html" : "/") + "\n  </head>");
    },
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const emit = (fileName: string, source: string) => this.emitFile({type: "asset", fileName, source});
        const home = bundle["index.html"];
        if (home?.type !== "asset") throw Error("Missing homepage");
        const styles = String(home.source).match(/<link rel="stylesheet"[^>]*>/g) ?? [];
        for (const [path, Page] of [["/privacy", Privacy], ["/terms", Terms]] as const) {
          emit(path.slice(1) + ".html", `<!doctype html><html lang="en"><head><meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <script src="/theme.js" data-live></script>
          <link rel="icon" href="/pencil.png">${metadata(path)}${styles.join("")}
          </head><body>${renderToStaticMarkup(createElement(Page))}</body></html>`);
        }
        emit("robots.txt", `User-agent: *\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`);
        emit("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${Object.keys(pages).map(path => `  <url><loc>${origin}${path}</loc></url>`).join("\n")}
</urlset>\n`);
        emit("llms.txt", `# SketchSpark

> SketchSpark is a browser whiteboard for making editable flowcharts, mind maps, org charts and software architecture diagrams.

Start with a blank board or template, describe a process to Ask AI when enabled, or import a Mermaid flowchart to rearrange its shapes visually. Mermaid support covers basic graph and flowchart syntax, excluding sequence diagrams and subgraphs.

Guest boards stay in the current browser. On the hosted service, sign in for cloud sync and shared rooms. Export JSON to keep an editable copy, SVG for scalable graphics, or PNG and PDF for sharing.

## Public resources

- [Diagram editor](${origin}/): Start a board or choose a template.
- [Diagram guide](${origin}/guide.html): Worked examples, Mermaid syntax, AI prompts and export options.
- [Privacy policy](${origin}/privacy): Storage, sharing and data sent to AI providers.
`);
      },
    },
  };
}
