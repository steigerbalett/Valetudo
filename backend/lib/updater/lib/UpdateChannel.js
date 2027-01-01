const CustomValetudoUpdateProvider = require("./update_provider/CustomValetudoUpdateProvider");
const GithubForkValetudoUpdateProvider = require("./update_provider/GithubForkValetudoUpdateProvider");
const GithubValetudoUpdateProvider = require("./update_provider/GithubValetudoUpdateProvider");

const ORIGINAL_CHANNEL = "original";
const CUSTOM_CHANNEL = "custom";

/**
 * To be able to switch back and forth between this fork and the original Valetudo without losing the config,
 * it must always be valid for both. Therefore, the type remains "github" and the fork is what is used unless the
 * original or an address has been selected explicitly. The original doesn't care about the implementationSpecificConfig.
 */
module.exports = {
    /**
     * @param {{type: string, implementationSpecificConfig?: {channel?: string}}} config
     * @return {string}
     */
    getUpdateProviderType: (config) => {
        if (config.type !== GithubValetudoUpdateProvider.TYPE) {
            return config.type;
        }

        switch (config.implementationSpecificConfig?.channel) {
            case ORIGINAL_CHANNEL:
                return GithubValetudoUpdateProvider.TYPE;
            case CUSTOM_CHANNEL:
                return CustomValetudoUpdateProvider.TYPE;
            default:
                return GithubForkValetudoUpdateProvider.TYPE;
        }
    },

    /**
     * @param {{implementationSpecificConfig?: {address?: string}}} config
     * @return {string}
     */
    getCustomAddress: (config) => {
        return config.implementationSpecificConfig?.address ?? "";
    },

    /**
     * @param {string} type
     * @param {string} [customAddress] Is kept for all types so that it's still there when coming back
     * @return {{type: string, implementationSpecificConfig: object}}
     */
    getConfigForUpdateProviderType: (type, customAddress) => {
        const address = customAddress ? {address: customAddress} : {};

        switch (type) {
            case GithubForkValetudoUpdateProvider.TYPE:
                // The config gets merged on load, so this needs to be set explicitly
                return {type: GithubValetudoUpdateProvider.TYPE, implementationSpecificConfig: {channel: "fork", ...address}};
            case GithubValetudoUpdateProvider.TYPE:
                return {type: GithubValetudoUpdateProvider.TYPE, implementationSpecificConfig: {channel: ORIGINAL_CHANNEL, ...address}};
            case CustomValetudoUpdateProvider.TYPE:
                return {type: GithubValetudoUpdateProvider.TYPE, implementationSpecificConfig: {channel: CUSTOM_CHANNEL, ...address}};
            default:
                return {type: type, implementationSpecificConfig: {...address}};
        }
    }
};
