import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import type { Root } from "hast";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VFile } from "vfile";

import {
  buildArticleNavigationManifest,
  resolveArticleNavigationProperties,
} from "../src/article-navigation";
import { normalizeOptions } from "../src/engine";
import type { BuildCtx, ProcessedContent } from "../src/quartz";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => fs.rm(directory, { recursive: true, force: true })),
  );
});

function note(slug: string, frontmatter: Record<string, unknown> = {}) {
  return { slug, relativePath: `${slug}.md`, frontmatter };
}

function contentLink(source: string, target: string): ProcessedContent {
  const file = new VFile("");
  file.data = { slug: source, relativePath: `${source}.md` };
  const tree: Root = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "p",
        properties: {},
        children: [
          {
            type: "element",
            tagName: "a",
            properties: { className: ["internal", "internal-link"], "data-slug": target },
            children: [{ type: "text", value: "Related" }],
          },
        ],
      },
    ],
  };
  return [tree, file];
}

describe("article navigation manifest", () => {
  it("resolves Article Navigator wikilinks and target titles", () => {
    const options = normalizeOptions({
      articleNavigation: true,
      previousArticleProperty: "PreviousEntry",
      nextArticleProperty: "NextEntry",
    });
    const manifest = buildArticleNavigationManifest(
      [
        note("Diary/Zulu earlier", { title: "Earlier entry" }),
        note("Diary/Current", {
          PreviousEntry: "[[Zulu earlier]]",
          NextEntry: "[[Alpha later|Continue]]",
        }),
        note("Diary/Alpha later"),
      ],
      options,
      { previous: "PreviousEntry", next: "NextEntry" },
    );

    expect(manifest.pages["Diary/Current"]).toEqual({
      previous: { slug: "Diary/Zulu earlier", title: "Earlier entry" },
      next: { slug: "Diary/Alpha later", title: "Alpha later" },
    });
  });

  it("explicit configured article keys win while automatic defaults retain legacy detection", async () => {
    const contentDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "quartz-article-nav-"));
    temporaryDirectories.push(contentDirectory);
    const settingsDirectory = path.join(
      contentDirectory,
      ".obsidian",
      "plugins",
      "article-navigator",
    );
    await fs.mkdir(settingsDirectory, { recursive: true });
    await fs.writeFile(
      path.join(settingsDirectory, "data.json"),
      JSON.stringify({ previousKey: "DetectedPrevious", nextKey: "DetectedNext" }),
      "utf8",
    );

    const properties = await resolveArticleNavigationProperties(
      { argv: { directory: contentDirectory } } as BuildCtx,
      normalizeOptions({
        previousArticleProperty: "FallbackPrevious",
        nextArticleProperty: "FallbackNext",
      }),
    );

    expect(properties).toEqual({ previous: "FallbackPrevious", next: "FallbackNext" });
    expect(
      await resolveArticleNavigationProperties(
        { argv: { directory: contentDirectory } } as BuildCtx,
        normalizeOptions({}),
      ),
    ).toEqual({ previous: "DetectedPrevious", next: "DetectedNext" });
    expect(
      await resolveArticleNavigationProperties(
        { argv: { directory: contentDirectory } } as BuildCtx,
        normalizeOptions({ articleKeySource: "explicit" }),
      ),
    ).toEqual({ previous: "PreviousArticle", next: "NextArticle" });
  });

  it("records a navigation target that is also linked intentionally in the note body", () => {
    const options = normalizeOptions({ articleNavigation: true });
    const allFiles = [
      note("Diary/Harbor Lantern", { NextArticle: "[[Quartz Orchard]]" }),
      note("Diary/Quartz Orchard"),
    ];
    const manifest = buildArticleNavigationManifest(
      allFiles,
      options,
      { previous: "PreviousArticle", next: "NextArticle" },
      [contentLink("Diary/Harbor Lantern", "Diary/Quartz Orchard")],
    );

    expect(manifest.pages["Diary/Harbor Lantern"]).toEqual({
      next: { slug: "Diary/Quartz Orchard", title: "Quartz Orchard" },
      contentLinks: ["Diary/Quartz Orchard"],
    });
  });
});

it("uses the authored source for staged builds and a custom config directory without publishing its data", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "article-context-"));
  temporaryDirectories.push(root);
  const source = path.join(root, "source");
  const stage = path.join(root, "stage");
  await fs.mkdir(path.join(source, "vault-config/plugins/article-navigator"), { recursive: true });
  await fs.mkdir(stage);
  await fs.writeFile(
    path.join(source, "vault-config/plugins/article-navigator/data.json"),
    JSON.stringify({ previousKey: "Before", nextKey: "After" }),
  );
  vi.stubEnv("QUARTZ_SOURCE_CONTENT_DIRECTORY", source);
  vi.stubEnv("QUARTZ_SETTINGS_NOTE_RECORD_PATH", "vault-config/plugin-settings.json");
  expect(
    await resolveArticleNavigationProperties(
      { argv: { directory: stage } } as BuildCtx,
      normalizeOptions({}),
    ),
  ).toEqual({ previous: "Before", next: "After" });
  expect(await fs.readdir(stage)).toEqual([]);
  await expect(
    resolveArticleNavigationProperties(
      { argv: { directory: stage } } as BuildCtx,
      normalizeOptions({ articleSettingsPath: "../outside.json" }),
    ),
  ).rejects.toThrow(/inside the content root/);
  await fs.writeFile(
    path.join(source, "vault-config/plugins/article-navigator/data.json"),
    "not JSON",
  );
  await expect(
    resolveArticleNavigationProperties(
      { argv: { directory: stage } } as BuildCtx,
      normalizeOptions({}),
    ),
  ).rejects.toThrow();
});
