const isInSubnet = require("is-in-subnet");
const {isIPv4} = require("net");

const GITHUB_REPOSITORY_REGEX = /^[a-z0-9-]+\/[a-z0-9._-]+$/i;
const LOCAL_HOSTNAME_REGEX = /^([^.]+|.+\.(local|lan|home|internal|home\.arpa|fritz\.box))$/i;

const TYPE = Object.freeze({
    GITHUB: "github",
    WEB: "web"
});

/**
 * @typedef {{type: string, repository?: string, url?: string}} UpdateSource
 */

/**
 * The checksums come from the same place as the binary.
 * Hence, without encryption, anyone on the way to the internet could replace both
 *
 * @param {string} hostname
 * @return {boolean}
 */
function isLocalHost(hostname) {
    if (isIPv4(hostname)) {
        return isInSubnet.isPrivate(hostname) || isInSubnet.isLocalhost(hostname);
    }

    return LOCAL_HOSTNAME_REGEX.test(hostname) && !hostname.startsWith("[");
}

module.exports = {
    TYPE: TYPE,

    /**
     * Supported are
     * - owner/repository
     * - the URL of anything that belongs to a repository on GitHub
     * - the URL of a directory that contains a valetudo_release_manifest.json and the binaries
     *
     * @param {string} address
     * @return {UpdateSource}
     * @throws {Error}
     */
    parse: (address) => {
        const trimmedAddress = (address ?? "").trim();
        let url;

        if (trimmedAddress === "") {
            throw new Error("There is no address for updates configured");
        }

        if (GITHUB_REPOSITORY_REGEX.test(trimmedAddress)) {
            return {type: TYPE.GITHUB, repository: trimmedAddress.replace(/\.git$/, "")};
        }

        try {
            url = new URL(/^[a-z]+:\/\//i.test(trimmedAddress) ? trimmedAddress : `https://${trimmedAddress}`);
        } catch (e) {
            throw new Error("The address for updates is invalid");
        }

        if (url.username !== "" || url.password !== "") {
            throw new Error("The address for updates must not contain credentials");
        }

        if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocalHost(url.hostname))) {
            throw new Error("The address for updates must start with https:// unless it is in the local network");
        }

        if (["github.com", "www.github.com"].includes(url.hostname)) {
            const repository = url.pathname.split("/").slice(1, 3).join("/").replace(/\.git$/, "");

            if (!GITHUB_REPOSITORY_REGEX.test(repository)) {
                throw new Error("The address for updates doesn't contain a GitHub repository");
            }

            return {type: TYPE.GITHUB, repository: repository};
        }

        return {
            type: TYPE.WEB,
            url: `${url.origin}${url.pathname}`.replace(/\/valetudo_release_manifest\.json$/, "").replace(/\/+$/, "")
        };
    }
};
