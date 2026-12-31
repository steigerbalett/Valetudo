const GithubValetudoUpdateProvider = require("./GithubValetudoUpdateProvider");
const Tools = require("../../../utils/Tools");
const {get} = require("../UpdaterUtils");

const VERSION_REGEX = /^(\d+)\.(\d+)\.(\d+)-DESB(\d+)$/;

/**
 * Provides the releases of the fork this build came from.
 *
 * Their version is the one of the Valetudo release they're based on + a suffix, such as 2026.12.0-DESB01
 */
class GithubForkValetudoUpdateProvider extends GithubValetudoUpdateProvider {
    /**
     * @return {Promise<Array<import("./ValetudoRelease")>>}
     */
    async fetchReleases() {
        const rawReleasesResponse = await get(this.getReleasesUrl());

        if (!Array.isArray(rawReleasesResponse?.data)) {
            throw new Error("GithubForkValetudoUpdateProvider: Received invalid releases response");
        }

        return this.parseReleaseOverviewApiResponse(rawReleasesResponse.data);
    }

    /**
     * @return {string}
     */
    getReleasesUrl() {
        const repository = Tools.READ_BUILD_METADATA()?.repository ?? GithubForkValetudoUpdateProvider.DEFAULT_REPOSITORY;

        return `https://api.github.com/repos/${repository}/releases`;
    }

    /**
     * There's a release for every push, but each of them contains everything there is.
     * Hence, there's no need to go through all of them one by one and only the newest one is returned.
     *
     * @param {object} data
     * @return {Array<import("./ValetudoRelease")>}
     */
    parseReleaseOverviewApiResponse(data) {
        return super.parseReleaseOverviewApiResponse(data).filter(release => {
            return VERSION_REGEX.test(release.version);
        }).sort((a, b) => {
            return GithubForkValetudoUpdateProvider.COMPARE_VERSIONS(b.version, a.version);
        }).slice(0, 1);
    }

    /**
     * @param {string} a
     * @param {string} b
     * @return {number}
     */
    static COMPARE_VERSIONS(a, b) {
        const [partsA, partsB] = [a, b].map(version => {
            return VERSION_REGEX.exec(version)?.slice(1).map(part => parseInt(part)) ?? [];
        });

        return partsA.map((part, i) => part - partsB[i]).find(difference => difference !== 0) ?? 0;
    }
}

// This isn't stored in the config as unmodified versions of Valetudo would refuse to load that
GithubForkValetudoUpdateProvider.TYPE = "github_fork";

GithubForkValetudoUpdateProvider.DEFAULT_REPOSITORY = "steigerbalett/Valetudo";

module.exports = GithubForkValetudoUpdateProvider;
