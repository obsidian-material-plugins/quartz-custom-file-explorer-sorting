import { expect, it } from "vitest";
import { buildVaultModel } from "../src/model";
import { createSortingService, normalizeOptions } from "../src/engine";

const note = (slug: string, frontmatter: Record<string, unknown> = {}) => ({
  slug,
  relativePath: `${slug}.md`,
  frontmatter,
});
it("all-note discovery stays compatible and Obsidian mode selects declared source notes", () => {
  const files = [
    "Book/ordinary",
    "Book/sortspec",
    "Book/Book",
    "Book/_settings",
    "Global",
    "Book/index",
  ].map((slug) => note(slug, { "sorting-spec": "< a-z" }));
  expect(buildVaultModel(files, normalizeOptions({})).specSources).toHaveLength(6);
  const selected = buildVaultModel(
    files,
    normalizeOptions({
      sourceNoteMode: "obsidian",
      indexNoteNameForFolderNotes: "_settings",
      additionalSortspecFile: "Global.md",
    }),
  ).specSources.map((source) => source.fileName);
  expect(selected).toEqual(
    expect.arrayContaining(["sortspec.md", "Book.md", "_settings.md", "Global.md", "index.md"]),
  );
  expect(selected).not.toContain("ordinary.md");
});

it("opt-in book panel icons participate without duplicate metadata and explicit icons win", () => {
  const files = [
    note("index", { "sorting-spec": "with-icon: star\n< a-z" }),
    note("z-book", { panel: 'icon: lucide:star\naccent: "#112233"\n' }),
    note("a-note"),
    note("b-explicit", { icon: "circle", panel: 'icon: lucide:star\naccent: "#112233"\n' }),
    note("c-invalid", { panel: "icon: lucide:star\naccent: invalid\n" }),
  ];
  const inputs = files
    .slice(1)
    .map((file) => ({ path: file.slug, value: file.slug, isFolder: false }));
  expect(createSortingService({ bookPanelIcons: true }).sort("/", inputs, files).items).toEqual([
    "z-book",
    "a-note",
    "b-explicit",
    "c-invalid",
  ]);
  expect(createSortingService().sort("/", inputs, files).items[0]).toBe("a-note");
  expect(files[1]!.frontmatter).not.toHaveProperty("icon");
});
