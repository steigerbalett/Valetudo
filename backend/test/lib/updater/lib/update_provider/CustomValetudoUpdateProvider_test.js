const assert = require("node:assert");
const http = require("http");
const { after, before, describe, it } = require("node:test");

const CustomValetudoUpdateProvider = require("../../../../../lib/updater/lib/update_provider/CustomValetudoUpdateProvider");

const SHA256 = "a".repeat(64);

describe("CustomValetudoUpdateProvider", () => {
    const files = {};
    let server;
    let url;

    before(async () => {
        server = http.createServer((req, res) => {
            res.statusCode = files[req.url] ? 200 : 404;
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify(files[req.url] ?? {}));
        });
        await new Promise(resolve => {
            server.listen(0, "127.0.0.1", () => resolve());
        });
        url = `http://127.0.0.1:${server.address().port}`;
    });

    after(() => {
        server.close();
    });

    it("sorts by date and offers previews only for the manual selection", async () => {
        const provider = new CustomValetudoUpdateProvider("someone/else");
        const releases = provider.parseReleaseOverviewApiResponse([
            {tag_name: "v2", published_at: "2027-01-02T00:00:00Z", draft: false, prerelease: false},
            {tag_name: "v4", published_at: "2027-01-04T00:00:00Z", draft: true, prerelease: false},
            {tag_name: "v3-beta", published_at: "2027-01-03T00:00:00Z", draft: false, prerelease: true},
            {tag_name: "v1", published_at: "2027-01-01T00:00:00Z", draft: false, prerelease: false},
        ]);
        assert.deepStrictEqual(releases.map(r => r.version), ["v3-beta", "v2", "v1"]);

        provider.fetchSelectableReleases = async () => releases;
        assert.deepStrictEqual((await provider.fetchReleases()).map(r => r.version), ["v2"]);
    });

    it("uses the checksums of the manifest or the ones of GitHub", async () => {
        const provider = new CustomValetudoUpdateProvider("someone/else");
        const release = {metaData: {githubReleaseUrl: `${url}/release`}};
        const assets = [
            {name: "valetudo-aarch64", digest: `sha256:${SHA256}`, browser_download_url: "https://example.com/a"},
            {name: "valetudo-armv7", browser_download_url: "https://example.com/b"},
            {name: "source.zip", digest: `sha256:${SHA256}`, browser_download_url: "https://example.com/c"},
        ];

        files["/release"] = {assets: assets};
        assert.deepStrictEqual(
            // @ts-ignore
            (await provider.fetchBinariesForRelease(release)).map(b => [b.name, b.sha256sum]),
            [["valetudo-aarch64", SHA256], ["valetudo-armv7", ""]]
        );

        files["/release"] = {assets: [...assets, {name: "valetudo_release_manifest.json", browser_download_url: `${url}/manifest`}]};
        files["/manifest"] = {version: "1", sha256sums: {"valetudo-aarch64": "b".repeat(64)}};
        assert.strictEqual(
            // @ts-ignore
            (await provider.fetchBinariesForRelease(release))[0].sha256sum,
            "b".repeat(64)
        );
    });

    it("supports a directory on a webserver", async () => {
        files["/valetudo/valetudo_release_manifest.json"] = {
            timestamp: "2027-01-01T00:00:00.000Z",
            version: "1.0.0",
            sha256sums: {"valetudo-aarch64": SHA256, "../evil": SHA256}
        };

        const provider = new CustomValetudoUpdateProvider(`${url}/valetudo/`);
        const [release] = await provider.fetchReleases();
        const binaries = await provider.fetchBinariesForRelease(release);

        assert.strictEqual(release.version, "1.0.0");
        assert.strictEqual(release.releaseTimestamp.toISOString(), "2027-01-01T00:00:00.000Z");
        assert.deepStrictEqual(binaries.map(b => [b.name, b.sha256sum, b.downloadUrl]), [
            ["valetudo-aarch64", SHA256, `${url}/valetudo/valetudo-aarch64`]
        ]);
    });

    it("explains what is wrong with the address", async () => {
        await assert.rejects(new CustomValetudoUpdateProvider("").fetchReleases(), e => e.type === "invalid_address");
    });
});
