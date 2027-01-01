const assert = require("node:assert");
const { describe, it } = require("node:test");

const UpdateSource = require("../../../../lib/updater/lib/UpdateSource");

describe("UpdateSource", () => {
    it("finds the repository on GitHub", () => {
        [
            "someone/Valetudo",
            " someone/Valetudo ",
            "someone/Valetudo.git",
            "github.com/someone/Valetudo",
            "https://github.com/someone/Valetudo",
            "https://github.com/someone/Valetudo/",
            "https://github.com/someone/Valetudo.git",
            "https://www.github.com/someone/Valetudo/releases/tag/1.0.0",
        ].forEach(address => {
            assert.deepStrictEqual(UpdateSource.parse(address), {type: "github", repository: "someone/Valetudo"}, address);
        });
    });

    it("accepts directories on other webservers", () => {
        [
            ["https://example.com/valetudo/", "https://example.com/valetudo"],
            ["https://example.com/valetudo/valetudo_release_manifest.json", "https://example.com/valetudo"],
            ["https://example.com", "https://example.com"],
            ["http://192.168.1.5:8000/", "http://192.168.1.5:8000"],
            ["http://nas/valetudo", "http://nas/valetudo"],
            ["http://nas.fritz.box/valetudo", "http://nas.fritz.box/valetudo"],
        ].forEach(([address, url]) => {
            assert.deepStrictEqual(UpdateSource.parse(address), {type: "web", url: url}, address);
        });
    });

    it("refuses everything else", () => {
        [
            undefined,
            "",
            "  ",
            "https://",
            "https://github.com/someone",
            "http://example.com/valetudo",
            "http://8.8.8.8/valetudo",
            "http://[2001:db8::1]/valetudo",
            "ftp://192.168.1.5/valetudo",
            "file:///data/valetudo",
            "https://user:password@example.com/valetudo",
        ].forEach(address => {
            assert.throws(() => UpdateSource.parse(address), undefined, address);
        });
    });
});
