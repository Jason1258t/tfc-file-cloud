import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, preview } from "vite";
import react from "@vitejs/plugin-react";

const demo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(demo, "../file-cloud");
const dir = await mkdtemp(join(tmpdir(), "file-cloud-slot-consumer-"));
const artifactDir = join(dir, "artifacts");
const npmArgs = ["--ignore-scripts", "--no-audit", "--no-fund"];
const run = (command, args, cwd) =>
  execFileSync(command, args, { cwd, stdio: "inherit" });
let server;
let browser;
try {
  run("node", ["--test", "test/preview-access.test.ts"], source);
  // Compile workspace source against the demo's lock-installed versions, never against a stale tarball.
  run(
    process.execPath,
    [
      join(demo, "node_modules/typescript/bin/tsc"),
      "-p",
      "tsconfig.json",
      "--noEmit",
    ],
    source,
  );
  run(
    process.execPath,
    [
      join(demo, "node_modules/typescript/bin/tsc"),
      "-p",
      "tsconfig.file-access.json",
    ],
    source,
  );
  await mkdir(artifactDir);
  const packed = JSON.parse(
    execFileSync(
      "npm",
      ["pack", "--ignore-scripts", "--json", "--pack-destination", artifactDir],
      { cwd: source },
    ),
  );
  const artifact = join(artifactDir, packed[0].filename);
  // The isolated consumer keeps every dependency from the demo lock. Only the package archive
  // version/path/integrity are replaced in the temporary consumer only.
  const nested = join(dir, "locked", "consumer");
  await mkdir(nested, { recursive: true });
  const consumerManifest = JSON.parse(
    await readFile(join(demo, "package.json"), "utf8"),
  );
  const lock = JSON.parse(
    await readFile(join(demo, "package-lock.json"), "utf8"),
  );
  const entry = lock.packages["node_modules/tfc-file-cloud"];
  const spec = "file:../../" + packed[0].filename;
  consumerManifest.dependencies["tfc-file-cloud"] = spec;
  lock.packages[""].dependencies["tfc-file-cloud"] = spec;
  entry.version = packed[0].version;
  entry.resolved = spec;
  entry.integrity = packed[0].integrity;
  await writeFile(
    join(nested, "package.json"),
    JSON.stringify(consumerManifest),
  );
  await writeFile(join(nested, "package-lock.json"), JSON.stringify(lock));
  await cp(artifact, join(dir, packed[0].filename));
  run("npm", ["ci", ...npmArgs], nested);
  assert.match(
    await readFile(
      join(
        nested,
        "node_modules/tfc-file-cloud/src/components/FilePreviewPure/FilePreviewPure.tsx",
      ),
      "utf8",
    ),
    /ViewWithRenderer/,
  );
  const fixture = join(demo, "test/slot-consumer");
  await mkdir(join(nested, "src"), { recursive: true });
  await cp(join(fixture, "fixture.tsx"), join(nested, "src/fixture.tsx"));
  await cp(join(fixture, "index.html"), join(nested, "index.html"));
  await build({ root: nested, plugins: [react()] });
  server = await preview({
    root: nested,
    preview: { host: "127.0.0.1", port: 0 },
  });
  const url = "http://127.0.0.1:" + server.httpServer.address().port;
  const { chromium } = await import(
    pathToFileURL(process.env.PLAYWRIGHT_MODULE).href
  );
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      page.setDefaultTimeout(5000);
      await page.goto(url);
      for (const kind of ["pdf", "docx", "txt", "zip"]) {
        await page.getByRole("button", { name: kind, exact: true }).click();
        const dialog = page.getByRole("dialog", { name: "Native " + kind });
        await dialog.getByText("Host bytes: " + kind).waitFor();
        assert.equal(await page.getByRole("dialog").count(), 1);
        assert.equal(
          await page.getByRole("region", { name: "Содержимое файла" }).count(),
          0,
        );
        await dialog.getByRole("button", { name: "Download scoped" }).click();
        await dialog.getByRole("button", { name: "Close native" }).click();
      }
      assert.deepEqual(await page.evaluate(() => window.calls.downloads), [
        "pdf",
        "docx",
        "txt",
        "zip",
      ]);
      await page.getByRole("button", { name: "md", exact: true }).click();
      await page.getByRole("heading", { name: "Scoped Markdown" }).waitFor();
      assert.equal(await page.evaluate(() => window.calls.legacyUrls), 0);
      await page.getByRole("button", { name: "Закрыть" }).click();
      await page.getByRole("button", { name: "Legacy", exact: true }).click();
      await page.getByRole("heading", { name: "Legacy Markdown" }).waitFor();
      await page.getByRole("button", { name: "Закрыть" }).click();
      await page
        .getByRole("button", { name: "unsupported", exact: true })
        .click();
      await page.getByText(/Превью доступно для Markdown/).waitFor();
      await page.getByRole("button", { name: "Закрыть" }).click();
      for (const action of [
        "Revoke and finish",
        "Replace same ID and finish",
      ]) {
        await page.getByRole("button", { name: "Delayed" }).click();
        await page.getByRole("button", { name: action }).click();
        await page.getByText("NotAllowedError", { exact: true }).waitFor();
        await page.getByRole("button", { name: "Close native" }).click();
      }
      await page.getByRole("button", { name: "Delayed" }).click();
      await page.getByRole("button", { name: "Close native" }).click();
      await page.getByRole("button", { name: "Finish", exact: true }).click();
      await page.waitForFunction(() =>
        window.calls.rejections.includes("AbortError"),
      );
      assert.equal(await page.getByText("Host bytes: pdf").count(), 0);
    } finally {
      await page.close();
    }
  }
  console.log(
    "Packed standalone renderer slot: handled native dispatch, unchanged fallback, closed/revoked access, desktop/narrow passed.",
  );
} finally {
  await browser?.close();
  if (server) await new Promise((resolve) => server.httpServer.close(resolve));
  await rm(dir, { force: true, recursive: true });
}
