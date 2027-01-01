import React from "react";
import {
    RestartAlt as ConfigRestoreIcon,
    SystemUpdateAlt as UpdaterIcon,
    Link as UpdateAddressIcon,
    Badge as FriendlyNameIcon,
    Equalizer as StatisticsIcon,
} from "@mui/icons-material";
import {ListMenu} from "../components/list_menu/ListMenu";
import PaperContainer from "../components/PaperContainer";
import {
    UpdaterConfiguration,
    Capability,
    useRestoreDefaultConfigurationMutation,
    useUpdaterConfigurationMutation,
    useUpdaterConfigurationQuery,
    useValetudoCustomizationsMutation,
    useValetudoCustomizationsQuery
} from "../api";
import {useCapabilitiesSupported} from "../CapabilitiesProvider";
import {ButtonListMenuItem} from "../components/list_menu/ButtonListMenuItem";
import {SelectListMenuItem, SelectListMenuItemOption} from "../components/list_menu/SelectListMenuItem";
import {SpacerListMenuItem} from "../components/list_menu/SpacerListMenuItem";
import { TextEditModalListMenuItem } from "../components/list_menu/TextEditModalListMenuItem";
import { DuststreamingListMenuItem } from "../components/list_menu/DuststreamingListMenuItem";
import { ActivationListMenuItem } from "./ValetudoActivation";
import {isAprilFools} from "../utils";
import {LinkListMenuItem} from "../components/list_menu/LinkListMenuItem";


const ConfigRestoreButtonListMenuItem = (): React.ReactElement => {
    const {
        mutate: restoreDefaultConfiguration,
        isPending: restoreDefaultConfigurationIsExecuting
    } = useRestoreDefaultConfigurationMutation();

    return (
        <ButtonListMenuItem
            primaryLabel="Restore Default Configuration"
            secondaryLabel="This will only affect Valetudo"
            icon={<ConfigRestoreIcon/>}
            buttonLabel="Go"
            buttonColor={"error"}
            confirmationDialog={{
                title: "Restore default Valetudo configuration?",
                body: "Are you sure that you want to restore the default configuration? This will not affect Wi-Fi settings, Map data etc."
            }}
            action={() => {
                restoreDefaultConfiguration();
            }}
            actionLoading={restoreDefaultConfigurationIsExecuting}
        />
    );
};

const FriendlyNameEditModalListMenuItem = (): React.ReactElement => {
    const {
        data: valetudoCustomizations,
        isPending: valetudoCustomizationsPending,
    } = useValetudoCustomizationsQuery();
    const {
        mutate: updateValetudoCustomizations,
        isPending: valetudoCustomizationsUpdating
    } = useValetudoCustomizationsMutation();

    const description = "Set a custom friendly name for Network Advertisement, MQTT etc.";
    let secondaryLabel = description;

    if (valetudoCustomizations && valetudoCustomizations.friendlyName !== "") {
        secondaryLabel = valetudoCustomizations.friendlyName;
    }

    return (
        <TextEditModalListMenuItem
            isLoading={valetudoCustomizationsPending || valetudoCustomizationsUpdating}
            value={valetudoCustomizations?.friendlyName ?? ""}

            dialog={{
                title: "Custom Friendly Name",
                description: description,

                validatingTransformer: (newValue: string) => {
                    return newValue.replace(/[^a-zA-Z0-9 -]/g, "").slice(0,24);
                },
                onSave: (newValue: string) => {
                    updateValetudoCustomizations({
                        friendlyName: newValue
                    });
                }
            }}

            icon={<FriendlyNameIcon/>}
            primaryLabel={"Custom Friendly Name"}
            secondaryLabel={secondaryLabel}
        />
    );
};

const updateProviders : Array<SelectListMenuItemOption> = [
    {
        value: "github_fork",
        label: "MOVA 50 DE SBMOD"
    },
    {
        value: "github",
        label: "Main (Original)"
    },
    {
        value: "custom",
        label: "Custom address"
    }
];

const UpdateProviderSelectListMenuItem = (): React.ReactElement => {
    const {
        data: storedConfiguration,
        isPending: configurationPending,
        isError: configurationError,
    } = useUpdaterConfigurationQuery();

    const {mutate: updateConfiguration, isPending: configurationUpdating} = useUpdaterConfigurationMutation();

    const disabled = configurationPending || configurationUpdating || configurationError;

    const currentValue = updateProviders.find(provider => provider.value === storedConfiguration?.updateProvider) ?? {value: "", label: ""};

    return (
        <SelectListMenuItem
            options={updateProviders}
            currentValue={currentValue}
            setValue={(e) => {
                updateConfiguration({
                    updateProvider: e.value
                } as UpdaterConfiguration);
            }}
            disabled={disabled}
            loadingOptions={false}
            loadError={configurationError}
            primaryLabel="Update Channel"
            secondaryLabel="Select the channel used by the inbuilt updater"
            icon={<UpdaterIcon/>}
        />
    );
};

const UpdateAddressEditModalListMenuItem = (): React.ReactElement | null => {
    const {data: storedConfiguration} = useUpdaterConfigurationQuery();
    const {mutate: updateConfiguration, isPending: configurationUpdating} = useUpdaterConfigurationMutation();

    if (storedConfiguration?.updateProvider !== "custom") {
        return null;
    }

    return (
        <TextEditModalListMenuItem
            isLoading={configurationUpdating}
            value={storedConfiguration.customAddress ?? ""}

            dialog={{
                title: "Update Address",
                description: "Enter the GitHub repository of another fork (owner/repository) or the URL of a directory containing the valetudo_release_manifest.json and the binaries. Only use sources you trust, as Valetudo has full access to the robot.",

                onSave: (newValue: string) => {
                    updateConfiguration({
                        updateProvider: "custom",
                        customAddress: newValue.trim()
                    });
                }
            }}

            icon={<UpdateAddressIcon/>}
            primaryLabel="Update Address"
            secondaryLabel={storedConfiguration.customAddress || "No address configured yet"}
        />
    );
};

const ValetudoOptions = (): React.ReactElement => {
    const [duststreamingCapabilitySupported] = useCapabilitiesSupported(
        Capability.Duststreaming,
    );

    const listItems = React.useMemo(() => {
        const items = [
            <ConfigRestoreButtonListMenuItem key={"configRestoreAction"}/>,
            <SpacerListMenuItem key={"spacer0"}/>,
            <FriendlyNameEditModalListMenuItem key={"friendlyName"}/>,
            <UpdateProviderSelectListMenuItem key={"updateProviderSelect"}/>,
            <UpdateAddressEditModalListMenuItem key={"updateAddress"}/>,
            <LinkListMenuItem
                key={"analytics"}
                url="/options/valetudo/analytics"
                primaryLabel="Analytics"
                secondaryLabel="Learn how we use your data"
                icon={<StatisticsIcon />}
            />,
        ];

        if (duststreamingCapabilitySupported) {
            items.push(
                <SpacerListMenuItem key={"spacer1"}/>,
                <DuststreamingListMenuItem key={"duststreaming"}/>
            );
        }

        if (isAprilFools) {
            items.unshift(
                <ActivationListMenuItem key={"activation"}/>,
                <SpacerListMenuItem key={"spacer2"}/>
            );
        }

        return items;
    }, [duststreamingCapabilitySupported]);

    return (
        <PaperContainer>
            <ListMenu
                primaryHeader={"Valetudo Options"}
                secondaryHeader={"Tunables and actions provided by Valetudo"}
                listItems={listItems}
            />
        </PaperContainer>
    );
};

export default ValetudoOptions;
