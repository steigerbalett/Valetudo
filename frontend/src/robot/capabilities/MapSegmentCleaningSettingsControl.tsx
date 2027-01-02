import React, {FunctionComponent} from "react";
import {
    Alert,
    Box,
    Button,
    Divider,
    FormControlLabel,
    Grid2,
    MenuItem,
    Paper,
    Switch,
    TextField,
    Typography
} from "@mui/material";
import {MeetingRoom as RoomSettingsIcon} from "@mui/icons-material";
import {
    MapSegmentCleaningSettings,
    MapSegmentCleaningSettingsConfiguration,
    MapSegmentCleaningSettingsProperties,
    PresetValue,
    useMapSegmentCleaningSettingsMutation,
    useMapSegmentCleaningSettingsPropertiesQuery,
    useMapSegmentCleaningSettingsQuery
} from "../../api";
import {deepCopy} from "../../utils";
import {presetFriendlyNames, sortPresets} from "../../presetUtils";
import DetailPageHeaderRow from "../../components/DetailPageHeaderRow";
import PaperContainer from "../../components/PaperContainer";
import {MapSegmentCleaningSettingsControlHelp} from "./res/MapSegmentCleaningSettingsControlHelp";

const SettingSelect: FunctionComponent<{
    label: string,
    value: string | number,
    options: Array<{value: string | number, label: string}>,
    disabled?: boolean,
    onChange: (value: string) => void
}> = ({label, value, options, disabled, onChange}) => {
    return (
        <Grid2 size={{xs: 6, md: 3}}>
            <TextField
                select
                fullWidth
                size="small"
                label={label}
                value={value}
                disabled={disabled}
                onChange={(e) => {
                    onChange(e.target.value);
                }}
            >
                {options.map(option => {
                    return <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>;
                })}
            </TextField>
        </Grid2>
    );
};

const getPresetOptions = (presets: Array<PresetValue>) => {
    return sortPresets(presets).map(preset => {
        return {value: preset, label: presetFriendlyNames[preset]};
    });
};

const getErrorMessage = (error: any): string => {
    return typeof error?.response?.data === "string" ? error.response.data : `${error?.message ?? error}`;
};

const RoomSettings: FunctionComponent<{
    segment: MapSegmentCleaningSettings,
    properties: MapSegmentCleaningSettingsProperties,
    onChange: (update: Partial<MapSegmentCleaningSettings>) => void
}> = ({segment, properties, onChange}) => {
    const {min, max} = properties.iterationCount;

    return (
        <Paper sx={{boxShadow: 3, padding: "1rem", mb: 2}}>
            <Typography variant="body1">{segment.name || `Room ${segment.id}`}</Typography>
            <Divider sx={{mt: 1, mb: 2}}/>
            <Grid2 container spacing={2}>
                <SettingSelect
                    label="Mode"
                    value={segment.mode}
                    options={getPresetOptions(properties.modes)}
                    onChange={value => onChange({mode: value as PresetValue})}
                />
                <SettingSelect
                    label="Fan speed"
                    value={segment.fanSpeed}
                    options={getPresetOptions(properties.fanSpeeds)}
                    disabled={segment.mode === "mop"}
                    onChange={value => onChange({fanSpeed: value as PresetValue})}
                />
                <SettingSelect
                    label="Water grade"
                    value={segment.waterGrade}
                    options={getPresetOptions(properties.waterGrades)}
                    disabled={segment.mode === "vacuum"}
                    onChange={value => onChange({waterGrade: value as PresetValue})}
                />
                <SettingSelect
                    label="Passes"
                    value={segment.iterations}
                    options={Array.from({length: max - min + 1}, (_, i) => {
                        return {value: min + i, label: `${min + i}`};
                    })}
                    onChange={value => onChange({iterations: Number(value)})}
                />
            </Grid2>
        </Paper>
    );
};

const MapSegmentCleaningSettingsControl: FunctionComponent = () => {
    const {
        data: configuration,
        error: configurationError,
        isFetching: configurationFetching,
        refetch: refetchConfiguration
    } = useMapSegmentCleaningSettingsQuery();
    const {data: properties} = useMapSegmentCleaningSettingsPropertiesQuery();
    const {
        mutate: updateConfiguration,
        isPending: configurationUpdating
    } = useMapSegmentCleaningSettingsMutation();

    const [editConfig, setEditConfig] = React.useState<MapSegmentCleaningSettingsConfiguration | null>(null);
    React.useEffect(() => {
        if (configuration) {
            setEditConfig(deepCopy(configuration));
        }
    }, [configuration]);

    const hasChanges = JSON.stringify(editConfig) !== JSON.stringify(configuration);

    return (
        <PaperContainer>
            <Grid2 container direction="row">
                <Box style={{width: "100%"}}>
                    <DetailPageHeaderRow
                        title="Room Settings"
                        icon={<RoomSettingsIcon/>}
                        helpText={MapSegmentCleaningSettingsControlHelp}
                        onRefreshClick={() => {
                            refetchConfiguration().catch(() => {
                                /* intentional */
                            });
                        }}
                        isRefreshing={configurationFetching}
                    />

                    <Box sx={{width: {xs: "100%", sm: "80%"}, mx: "auto", mt: 2}}>
                        {
                            configurationError &&
                            <>
                                <Typography color="error">
                                    Error loading the room settings. The robot might not have reported them yet.
                                </Typography>
                                <Typography variant="body2" color="textSecondary" sx={{mb: 2}}>
                                    {getErrorMessage(configurationError)}
                                </Typography>
                            </>
                        }
                        {
                            editConfig && properties &&
                            <>
                                <FormControlLabel
                                    sx={{mb: 2}}
                                    control={
                                        <Switch
                                            checked={editConfig.enabled}
                                            onChange={(e) => {
                                                setEditConfig({...editConfig, enabled: e.target.checked});
                                            }}
                                        />
                                    }
                                    label="Use individual settings for each room"
                                />
                                {
                                    editConfig.enabled && editConfig.segments.map(segment => {
                                        return (
                                            <RoomSettings
                                                key={segment.id}
                                                segment={segment}
                                                properties={properties}
                                                onChange={update => {
                                                    setEditConfig({
                                                        ...editConfig,
                                                        segments: editConfig.segments.map(s => {
                                                            return s.id === segment.id ? {...s, ...update} : s;
                                                        })
                                                    });
                                                }}
                                            />
                                        );
                                    })
                                }
                                {
                                    hasChanges &&
                                    <Alert severity="info" sx={{mb: 2}}>There are unsaved changes.</Alert>
                                }
                                <Box>
                                    <Button
                                        variant="outlined"
                                        color="success"
                                        sx={{mb: 2}}
                                        disabled={!hasChanges}
                                        loading={configurationUpdating}
                                        onClick={() => {
                                            updateConfiguration(editConfig);
                                        }}
                                    >
                                        Save
                                    </Button>
                                </Box>
                            </>
                        }
                    </Box>
                </Box>
            </Grid2>
        </PaperContainer>
    );
};

export default MapSegmentCleaningSettingsControl;
