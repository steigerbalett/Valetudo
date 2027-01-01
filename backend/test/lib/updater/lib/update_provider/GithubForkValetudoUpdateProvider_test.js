const assert = require("node:assert");
const { describe, it } = require("node:test");

const GithubForkValetudoUpdateProvider = require("../../../../../lib/updater/lib/update_provider/GithubForkValetudoUpdateProvider");
const Tools = require("../../../../../lib/utils/Tools");
const UpdaterUtils = require("../../../../../lib/updater/lib/UpdaterUtils");

const release = (version, publishedAt, options = {}) => {
    return {
        tag_name: version,
        published_at: publishedAt,
        body: "",
        url: `https://api.github.com/${version}`,
        prerelease: false,
        draft: false,
        ...options
    };
};

describe("GithubForkValetudoUpdateProvider", () => {
    const provider = new GithubForkValetudoUpdateProvider();
    const getVersions = (data) => provider.parseReleaseOverviewApiResponse(data).map(r => r.version);

    it("sorts the releases by their version", () => {
        assert.deepStrictEqual(getVersions([
            release("2026.12.0-DESB02", "2027-01-02T00:00:00Z"),
            release("2026.12.0-DESB10", "2027-01-01T00:00:00Z"),
            release("2026.12.0-DESB09", "2027-01-03T00:00:00Z"),
        ]), ["2026.12.0-DESB10", "2026.12.0-DESB09", "2026.12.0-DESB02"]);
    });

    it("only offers the newest release as an update", async () => {
        const provider = new GithubForkValetudoUpdateProvider();
        provider.fetchSelectableReleases = async () => {
            return provider.parseReleaseOverviewApiResponse([
                release("2026.12.0-DESB02", "2027-01-02T00:00:00Z"),
                release("2026.12.0-DESB03", "2027-01-03T00:00:00Z"),
            ]);
        };

        assert.deepStrictEqual((await provider.fetchReleases()).map(r => r.version), ["2026.12.0-DESB03"]);
    });

    it("considers the version of Valetudo first", () => {
        assert.deepStrictEqual(getVersions([
            release("2026.12.0-DESB25", "2027-03-01T00:00:00Z"),
            release("2027.2.0-DESB01", "2027-02-01T00:00:00Z"),
        ]), ["2027.2.0-DESB01", "2026.12.0-DESB25"]);
    });

    it("ignores drafts and everything that isn't a release of this fork", () => {
        assert.deepStrictEqual(getVersions([
            release("2027.02.0", "2027-02-01T00:00:00Z"),
            release("2027.02.0-DESB01", "2027-02-01T00:00:00Z", {draft: true}),
            release("2027.02.0-DESB01-test", "2027-02-01T00:00:00Z"),
        ]), []);
    });

    it("leads to an update when coming from any other version", () => {
        const releases = provider.parseReleaseOverviewApiResponse([release("2026.12.0-DESB03", "2027-01-02T00:00:00Z")]);

        ["2026.12.0", "2026.12.0-DESB01"].forEach(version => {
            assert.strictEqual(UpdaterUtils.determineReleaseToDownload(releases, version, false).updateRequired, true);
        });
        assert.strictEqual(UpdaterUtils.determineReleaseToDownload(releases, "2026.12.0-DESB03", false).updateRequired, false);
    });

    it("uses the repository that built it", (t) => {
        t.mock.method(Tools, "READ_BUILD_METADATA", () => ({repository: "someone/else"}));
        assert.strictEqual(provider.getReleasesUrl(), "https://api.github.com/repos/someone/else/releases");

        Tools.READ_BUILD_METADATA = () => ({});
        assert.strictEqual(provider.getReleasesUrl(), "https://api.github.com/repos/steigerbalett/Valetudo/releases");
    });
});
