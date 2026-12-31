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
    Stack,
    Switch,
    TextField,
    Typography
} from "@mui/material";
import {Opacity as FloorDetergentIcon} from "@mui/icons-material";
import {
    FloorDetergentConfiguration,
    FloorDetergentDiagnostics,
    FloorDetergentMaterial,
    FloorDetergentStatus,
    FloorDetergentTank,
    useFloorDetergentConfigurationMutation,
    useFloorDetergentConfigurationQuery,
    useFloorDetergentDiagnosticsMutation,
    useFloorDetergentPropertiesQuery,
    useFloorDetergentStatusQuery
} from "../../api";
import {deepCopy} from "../../utils";
import DetailPageHeaderRow from "../../components/DetailPageHeaderRow";
import PaperContainer from "../../components/PaperContainer";
import {FloorDetergentControlHelp} from "./res/FloorDetergentControlHelp";

const MATERIAL_LABELS: Record<FloorDetergentMaterial, string> = {
    wood: "Wood",
    tile: "Tile / Stone",
    generic: "Other floors"
};

const STATE_LABELS: Record<FloorDetergentStatus["state"], string> = {
    idle: "Idle",
    draining: "Draining the internal water tank",
    starting: "Starting",
    cleaning: "Cleaning"
};

const getTankLabel = (tank: FloorDetergentTank, config: FloorDetergentConfiguration): string => {
    if (tank === "none") {
        return "No detergent";
    }

    const label = config.tanks[tank].label.trim();
    return `Tank ${tank.toUpperCase()}${label ? ` (${label})` : ""}`;
};

const Section: FunctionComponent<{title: string, children: React.ReactNode}> = ({title, children}) => {
    return (
        <Paper sx={{boxShadow: 3, padding: "1rem", mb: 2}}>
            <Typography variant="body1">{title}</Typography>
            <Divider sx={{mt: 1, mb: 2}}/>
            {children}
        </Paper>
    );
};

const FloorDetergentStatusSection: FunctionComponent<{config: FloorDetergentConfiguration}> = ({config}) => {
    const {data: status, isError} = useFloorDetergentStatusQuery();

    if (isError) {
        return <Section title="Status"><Typography color="error">Error loading status.</Typography></Section>;
    }
    if (!status) {
        return null;
    }

    const {firmware} = status;
    const formatRaw = (value: number | null) => {
        return value === null ? "n/a" : value;
    };

    return (
        <Section title="Status">
            <Typography variant="body2">State: {STATE_LABELS[status.state]}</Typography>
            <Typography variant="body2">
                Selected: {status.activeTank ? getTankLabel(status.activeTank, config) : "Not selected by Valetudo yet"}
            </Typography>
            {
                status.pending.length > 0 &&
                <Typography variant="body2">
                    Up next: {status.pending.map(group => {
                        return `${group.tank ? `${getTankLabel(group.tank, config)}, ` : ""}${group.segmentIds.length} room(s)`;
                    }).join("; ")}
                </Typography>
            }
            <Typography variant="body2" color="textSecondary" sx={{mt: 1}}>
                Firmware values: Tank A {formatRaw(firmware.tankA)},
                Tank B {formatRaw(firmware.tankB)},
                mopping {formatRaw(firmware.mopWithDetergent)},
                mop washing {formatRaw(firmware.washWithDetergent)},
                tank type {formatRaw(firmware.tankType)}
            </Typography>
        </Section>
    );
};

const FloorDetergentDiagnosticsSection: FunctionComponent = () => {
    const [snapshot, setSnapshot] = React.useState<FloorDetergentDiagnostics | null>(null);
    const [current, setCurrent] = React.useState<FloorDetergentDiagnostics | null>(null);
    const {mutate: readValues, isPending} = useFloorDetergentDiagnosticsMutation();

    const text = React.useMemo(() => {
        if (!snapshot) {
            return "";
        }
        if (!current) {
            return Object.entries(snapshot).map(([key, value]) => `${key}=${value}`).join(" ");
        }

        const changes = [...new Set([...Object.keys(snapshot), ...Object.keys(current)])].filter(key => {
            return snapshot[key] !== current[key];
        });

        return changes.map(key => {
            return `${key}: ${snapshot[key] ?? "n/a"} -> ${current[key] ?? "n/a"}`;
        }).join("\n") || "No differences";
    }, [snapshot, current]);

    return (
        <Section title="Diagnostics">
            <Typography variant="body2" color="textSecondary" sx={{mb: 2}}>
                Read the firmware values, change something on the dock such as emptying one tank, and then compare.
                This does not change any settings.
            </Typography>
            <Stack direction="row" spacing={1}>
                <Button
                    variant="outlined"
                    loading={isPending}
                    onClick={() => {
                        readValues(undefined, {
                            onSuccess: (values) => {
                                setSnapshot(values);
                                setCurrent(null);
                            }
                        });
                    }}
                >
                    Read values
                </Button>
                <Button
                    variant="outlined"
                    disabled={!snapshot}
                    loading={isPending}
                    onClick={() => {
                        readValues(undefined, {onSuccess: setCurrent});
                    }}
                >
                    Compare
                </Button>
            </Stack>
            {
                text &&
                <Typography
                    variant="body2"
                    sx={{mt: 2, fontFamily: "monospace", whiteSpace: "pre-wrap", overflowWrap: "anywhere", userSelect: "text"}}
                >
                    {text}
                </Typography>
            }
        </Section>
    );
};

const FloorDetergentControl: FunctionComponent = () => {
    const {
        data: configuration,
        isError: configurationError,
        isFetching: configurationFetching,
        refetch: refetchConfiguration
    } = useFloorDetergentConfigurationQuery();
    const {data: properties} = useFloorDetergentPropertiesQuery();
    const {
        mutate: updateConfiguration,
        isPending: configurationUpdating
    } = useFloorDetergentConfigurationMutation();

    const [editConfig, setEditConfig] = React.useState<FloorDetergentConfiguration | null>(null);
    React.useEffect(() => {
        if (configuration) {
            setEditConfig(deepCopy(configuration));
        }
    }, [configuration]);

    const edit = (fn: (config: FloorDetergentConfiguration) => void) => {
        if (editConfig) {
            const newConfig = deepCopy(editConfig);
            fn(newConfig);
            setEditConfig(newConfig);
        }
    };
    const hasChanges = JSON.stringify(editConfig) !== JSON.stringify(configuration);

    return (
        <PaperContainer>
            <Grid2 container direction="row">
                <Box style={{width: "100%"}}>
                    <DetailPageHeaderRow
                        title="Floor Detergents"
                        icon={<FloorDetergentIcon/>}
                        helpText={FloorDetergentControlHelp}
                        onRefreshClick={() => {
                            refetchConfiguration().catch(() => {
                                /* intentional */
                            });
                        }}
                        isRefreshing={configurationFetching}
                    />

                    <Box sx={{width: {xs: "100%", sm: "60%"}, mx: "auto", mt: 2}}>
                        {
                            configurationError &&
                            <Typography color="error">Error loading the detergent configuration.</Typography>
                        }
                        {
                            editConfig && properties &&
                            <>
                                <Section title="Detergent by floor material">
                                    <FormControlLabel
                                        control={
                                            <Switch
                                                checked={editConfig.enabled}
                                                onChange={(e) => {
                                                    edit(c => {
                                                        c.enabled = e.target.checked;
                                                    });
                                                }}
                                            />
                                        }
                                        label="Select the tank based on the floor material"
                                    />
                                </Section>

                                <Section title="Tank contents">
                                    <Stack spacing={2}>
                                        {(["a", "b"] as const).map(tank => {
                                            return (
                                                <TextField
                                                    fullWidth
                                                    size="small"
                                                    key={tank}
                                                    label={`Tank ${tank.toUpperCase()}`}
                                                    placeholder="e.g. wood floor cleaner"
                                                    value={editConfig.tanks[tank].label}
                                                    slotProps={{htmlInput: {maxLength: 40}}}
                                                    onChange={(e) => {
                                                        edit(c => {
                                                            c.tanks[tank].label = e.target.value;
                                                        });
                                                    }}
                                                />
                                            );
                                        })}
                                    </Stack>
                                </Section>

                                <Section title="Which tank for which floor">
                                    <Stack spacing={2}>
                                        {(["wood", "tile", "generic"] as const).map(material => {
                                            return (
                                                <TextField
                                                    select
                                                    fullWidth
                                                    size="small"
                                                    key={material}
                                                    label={MATERIAL_LABELS[material]}
                                                    value={editConfig.materials[material]}
                                                    onChange={(e) => {
                                                        edit(c => {
                                                            c.materials[material] = e.target.value as FloorDetergentTank;
                                                        });
                                                    }}
                                                >
                                                    {properties.tanks.map(tank => {
                                                        return (
                                                            <MenuItem key={tank} value={tank}>
                                                                {getTankLabel(tank, editConfig)}
                                                            </MenuItem>
                                                        );
                                                    })}
                                                </TextField>
                                            );
                                        })}
                                        <FormControlLabel
                                            control={
                                                <Switch
                                                    checked={editConfig.splitFullCleanup}
                                                    onChange={(e) => {
                                                        edit(c => {
                                                            c.splitFullCleanup = e.target.checked;
                                                        });
                                                    }}
                                                />
                                            }
                                            label="Also split full cleanups"
                                        />
                                        <FormControlLabel
                                            control={
                                                <Switch
                                                    checked={editConfig.drainOnSwitch}
                                                    onChange={(e) => {
                                                        edit(c => {
                                                            c.drainOnSwitch = e.target.checked;
                                                        });
                                                    }}
                                                />
                                            }
                                            label="Drain before switching"
                                        />
                                    </Stack>
                                </Section>

                                {
                                    hasChanges &&
                                    <Alert severity="info" sx={{mb: 2}}>There are unsaved changes.</Alert>
                                }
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

                                <FloorDetergentStatusSection config={configuration ?? editConfig}/>
                                <FloorDetergentDiagnosticsSection/>
                            </>
                        }
                    </Box>
                </Box>
            </Grid2>
        </PaperContainer>
    );
};

export default FloorDetergentControl;
