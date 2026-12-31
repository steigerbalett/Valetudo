const GithubForkValetudoUpdateProvider = require("./update_provider/GithubForkValetudoUpdateProvider");
const GithubValetudoUpdateProvider = require("./update_provider/GithubValetudoUpdateProvider");

const ORIGINAL_CHANNEL = "original";

/**
 * To be able to switch back and forth between this fork and the original Valetudo without losing the config,
 * it must always be valid for both. Therefore, the type remains "github" and the fork is what is used unless the
 * original has been selected explicitly. The original doesn't care about the implementationSpecificConfig.
 */
module.exports = {
    /**
     * @param {{type: string, implementationSpecificConfig?: {channel?: string}}} config
     * @return {string}
     */
    getUpdateProviderType: (config) => {
        if (config.type === GithubValetudoUpdateProvider.TYPE && config.implementationSpecificConfig?.channel !== ORIGINAL_CHANNEL) {
            return GithubForkValetudoUpdateProvider.TYPE;
        }

        return config.type;
    },

    /**
     * @param {string} type
     * @return {{type: string, implementationSpecificConfig: object}}
     */
    getConfigForUpdateProviderType: (type) => {
        switch (type) {
            case GithubForkValetudoUpdateProvider.TYPE:
                // The config gets merged on load, so this needs to be set explicitly
                return {type: GithubValetudoUpdateProvider.TYPE, implementationSpecificConfig: {channel: "fork"}};
            case GithubValetudoUpdateProvider.TYPE:
                return {type: GithubValetudoUpdateProvider.TYPE, implementationSpecificConfig: {channel: ORIGINAL_CHANNEL}};
            default:
                return {type: type, implementationSpecificConfig: {}};
        }
    }
};
