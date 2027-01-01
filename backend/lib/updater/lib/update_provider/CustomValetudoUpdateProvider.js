const GithubValetudoUpdateProvider = require("./GithubValetudoUpdateProvider");
const UpdateSource = require("../UpdateSource");
const ValetudoRelease = require("./ValetudoRelease");
const ValetudoReleaseBinary = require("./ValetudoReleaseBinary");
const ValetudoUpdaterError = require("../ValetudoUpdaterError");
const {get} = require("../UpdaterUtils");

const SHA256_REGEX = /^[0-9a-f]{64}$/;
const BINARY_NAME_REGEX = /^valetudo-[a-z0-9]+(-lowmem)?(\.upx)?$/;

/**
 * Provides the releases of any other fork on GitHub or the single one in a directory on any other webserver.
 * As nothing is known about how others name their versions, their order is solely based on the release date
 */
class CustomValetudoUpdateProvider extends GithubValetudoUpdateProvider {
    /**
     * @param {string} address
     */
    constructor(address) {
        super();

        this.address = address;
    }

    /**
     * @return {Promise<Array<import("./ValetudoRelease")>>}
     */
    async fetchReleases() {
        const releases = await this.fetchSelectableReleases();

        return releases.filter(release => release.metaData.prerelease !== true).slice(0, 1);
    }

    /**
     * @return {Promise<Array<import("./ValetudoRelease")>>}
     */
    async fetchSelectableReleases() {
        const source = this.getSource();

        if (source.type === UpdateSource.TYPE.WEB) {
            return [await this.fetchWebRelease(source.url)];
        }

        const response = await get(`https://api.github.com/repos/${source.repository}/releases`);

        if (!Array.isArray(response?.data)) {
            throw new Error("CustomValetudoUpdateProvider: Received invalid releases response");
        }

        return this.parseReleaseOverviewApiResponse(response.data);
    }

    /**
     * @param {import("./ValetudoRelease")} release
     * @return {Promise<Array<import("./ValetudoReleaseBinary")>>}
     */
    async fetchBinariesForRelease(release) {
        if (release.metaData.binaries) {
            return release.metaData.binaries;
        }

        const response = await get(release.metaData.githubReleaseUrl);
        // @ts-ignore
        const assets = response?.data?.assets;

        if (!Array.isArray(assets)) {
            throw new Error("CustomValetudoUpdateProvider: Received invalid release response");
        }

        const manifestAsset = assets.find(asset => asset.name === GithubValetudoUpdateProvider.MANIFEST_NAME);
        let checksums = {};

        if (manifestAsset) {
            // @ts-ignore
            checksums = (await get(manifestAsset.browser_download_url)).data?.sha256sums ?? {};
        }

        return this.buildBinaries(assets.map(asset => {
            return {
                name: asset.name,
                // GitHub also calculates them on its own
                sha256sum: checksums[asset.name] ?? asset.digest?.replace(/^sha256:/, ""),
                downloadUrl: asset.browser_download_url
            };
        }));
    }

    /**
     * @param {object} data
     * @return {Array<import("./ValetudoRelease")>}
     */
    parseReleaseOverviewApiResponse(data) {
        return data.filter(rR => rR.draft === false).map(rR => {
            return new ValetudoRelease({
                version: rR.tag_name,
                releaseTimestamp: new Date(rR.published_at),
                changelog: rR.body,
                metaData: {
                    githubReleaseUrl: rR.url,
                    prerelease: rR.prerelease
                }
            });
        }).sort((a, b) => {
            return b.releaseTimestamp.getTime() - a.releaseTimestamp.getTime();
        });
    }

    /**
     * @private
     * @param {string} url
     * @return {Promise<import("./ValetudoRelease")>}
     */
    async fetchWebRelease(url) {
        /** @type {any} */
        const manifest = (await get(`${url}/${GithubValetudoUpdateProvider.MANIFEST_NAME}`)).data;

        if (typeof manifest?.version !== "string" || typeof manifest.sha256sums !== "object" || manifest.sha256sums === null) {
            throw new Error(`CustomValetudoUpdateProvider: Invalid ${GithubValetudoUpdateProvider.MANIFEST_NAME}`);
        }

        const timestamp = new Date(manifest.timestamp);

        return new ValetudoRelease({
            version: manifest.version,
            releaseTimestamp: isNaN(timestamp.getTime()) ? new Date(0) : timestamp,
            changelog: typeof manifest.changelog === "string" ? manifest.changelog : "",
            metaData: {
                binaries: this.buildBinaries(Object.entries(manifest.sha256sums).map(([name, sha256sum]) => {
                    return {
                        name: name,
                        sha256sum: sha256sum,
                        downloadUrl: `${url}/${name}`
                    };
                }))
            }
        });
    }

    /**
     * @private
     * @param {Array<{name: string, sha256sum: any, downloadUrl: string}>} files
     * @return {Array<import("./ValetudoReleaseBinary")>}
     */
    buildBinaries(files) {
        return files.filter(file => BINARY_NAME_REGEX.test(file.name)).map(file => {
            const sha256sum = String(file.sha256sum).toLowerCase();

            return new ValetudoReleaseBinary({
                name: file.name,
                // Without a valid one, the download will be refused
                sha256sum: SHA256_REGEX.test(sha256sum) ? sha256sum : "",
                downloadUrl: file.downloadUrl
            });
        });
    }

    /**
     * @private
     * @return {import("../UpdateSource").UpdateSource}
     */
    getSource() {
        try {
            return UpdateSource.parse(this.address);
        } catch (e) {
            throw new ValetudoUpdaterError(ValetudoUpdaterError.ERROR_TYPE.INVALID_ADDRESS, e.message);
        }
    }
}

// This isn't stored in the config as unmodified versions of Valetudo would refuse to load that
CustomValetudoUpdateProvider.TYPE = "custom";

module.exports = CustomValetudoUpdateProvider;
