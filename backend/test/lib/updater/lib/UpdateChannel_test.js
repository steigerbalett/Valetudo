const assert = require("node:assert");
const { describe, it } = require("node:test");

const UpdateChannel = require("../../../../lib/updater/lib/UpdateChannel");

describe("UpdateChannel", () => {
    it("uses the fork by default", () => {
        assert.strictEqual(UpdateChannel.getUpdateProviderType({type: "github", implementationSpecificConfig: {}}), "github_fork");
        assert.strictEqual(UpdateChannel.getUpdateProviderType({type: "github"}), "github_fork");
    });

    it("remembers the selection", () => {
        ["github", "github_fork", "github_nightly", "custom"].forEach(type => {
            assert.strictEqual(UpdateChannel.getUpdateProviderType(UpdateChannel.getConfigForUpdateProviderType(type)), type);
        });
    });

    it("only stores types known to the original Valetudo", () => {
        ["github", "github_fork", "custom"].forEach(type => {
            assert.strictEqual(UpdateChannel.getConfigForUpdateProviderType(type).type, "github");
        });
    });

    it("keeps the custom address when switching", () => {
        ["github", "github_fork", "github_nightly", "custom"].forEach(type => {
            assert.strictEqual(UpdateChannel.getCustomAddress(UpdateChannel.getConfigForUpdateProviderType(type, "someone/else")), "someone/else");
        });
        assert.strictEqual(UpdateChannel.getCustomAddress({type: "github"}), "");
    });
});
